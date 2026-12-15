import { queueClubAdministrators, readNotificationSettings } from '../settings/club-notifications';
import { notificationRule } from '../settings/notification-rules';
import { BadRequestException, Injectable, Logger, NotFoundException, Optional, ServiceUnavailableException } from '@nestjs/common';
import { LeadRequestStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { AcceptLeadDto } from './accept-lead.dto';
import type { AuthUser } from '../auth/auth.types';
import type { CreateLeadDto } from './create-lead.dto';
import { currentLeadConsentVersion } from '../common/lead-consent';
import { LessonsService } from '../lessons/lessons.service';
import { LeadEventsService } from './lead-events.service';

@Injectable()
export class LeadsService {
  private readonly logger = new Logger(LeadsService.name);
  constructor(private readonly prisma: PrismaService, @Optional() private readonly lessons?: LessonsService,
    @Optional() private readonly events?: LeadEventsService) {}

  async create(dto: CreateLeadDto, consentSource: 'LANDING' | 'VK' = 'LANDING'): Promise<{ success: true; leadId: string; message: string }> {
    if (process.env.PUBLIC_LEADS_ENABLED !== 'true' && process.env.NODE_ENV === 'production') {
      throw new ServiceUnavailableException('Приём заявок временно отключён');
    }
    const currentConsentVersion = currentLeadConsentVersion();
    if (dto.consentVersion !== currentConsentVersion) {
      throw new BadRequestException('Текст согласия обновился. Обновите страницу и подтвердите актуальную редакцию');
    }
    const consentedAt = new Date();
    const result = await this.retrySerializable(async tx => {
      if (dto.serviceId && !await tx.service.findUnique({ where: { id: dto.serviceId }, select: { id: true } })) {
        throw new NotFoundException('Услуга не найдена');
      }
      const pending = await tx.leadRequest.findFirst({
        where: { phone: dto.phone, status: LeadRequestStatus.PENDING },
        orderBy: { createdAt: 'desc' },
      });
      const lead = pending
        ? pending
        : await tx.leadRequest.create({
            data: {
              firstName: dto.firstName,
              phone: dto.phone,
              email: dto.email,
              preferences: [dto.direction?.trim() ? `Направление: ${dto.direction.trim()}` : '', dto.notes?.trim(), dto.preferences?.trim()].filter(Boolean).join('\n') || undefined,
              serviceId: dto.serviceId,
              consentVersion: dto.consentVersion,
              consentedAt,
              consentSource,
            },
          });
      return { lead, created: !pending };
    });
    if (result.created && this.events) {
      // The record is already committed and remains available if an alert fails.
      try {
        const settings = await readNotificationSettings(this.prisma);
        if (settings?.leadCrmAlert !== false) {
          const service = result.lead.serviceId
            ? await this.prisma.service.findUnique({ where: { id: result.lead.serviceId }, select: { title: true, name: true } })
            : null;
          this.events.publish({ id: result.lead.id, clientName: result.lead.firstName, phone: result.lead.phone,
            serviceName: dto.direction?.trim() || service?.title || service?.name || 'Услуга не указана', createdAt: result.lead.createdAt.toISOString() });
        }
      } catch {
        this.logger.warn({ event: 'lead_crm_alert_failed', leadId: result.lead.id });
      }
    }
    // Retry a missing outbox entry on resubmission, using the saved lead rather
    // than new input. The stable notification key also covers already sent rows.
    if (result.created || result.lead.consentSource === consentSource) {
      const notificationDto = result.created ? dto : {
        ...dto, firstName: result.lead.firstName, phone: result.lead.phone,
        serviceId: result.lead.serviceId ?? undefined,
        direction: result.lead.preferences?.split('\n').find(line => line.startsWith('Направление: '))?.slice('Направление: '.length),
      };
      try {
        await this.retrySerializable(tx => this.notifyAdministrator(tx, result.lead.id, notificationDto, consentSource));
      } catch (error: unknown) {
        this.logger.error({ event: 'lead_notification_queue_failed', leadId: result.lead.id, source: consentSource,
          message: 'Не удалось поставить уведомление VK в очередь. Заявка сохранена; повторная отправка восстановит уведомление.',
          errorType: error instanceof Error ? error.name : 'UnknownError',
          errorCode: typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined });
      }
    }
    return { success: true, leadId: '', message: 'Заявка успешно принята' };
  }

  async accept(id: string, dto: AcceptLeadDto, actor?: AuthUser) {
    return this.retrySerializable(async tx => {
      const lead = await tx.leadRequest.findUnique({ where: { id } });
      if (!lead) throw new NotFoundException('Заявка не найдена');
      if (lead.status !== LeadRequestStatus.PENDING) throw new BadRequestException('Заявка уже обработана');
      const serviceId = dto.lesson?.serviceId || lead.serviceId;
      if (dto.lesson && !serviceId) throw new BadRequestException('Выберите услугу для занятия');
      if (dto.lesson && !dto.isRider) throw new BadRequestException('Для записи на занятие отметьте клиента как всадника');

      const existing = await tx.client.findUnique({ where: { phone: dto.phone } });
      const data = {
        firstName: dto.firstName,
        lastName: dto.lastName?.trim() ?? '',
        name: [dto.firstName, dto.lastName?.trim()].filter(Boolean).join(' '),
        phone: dto.phone,
        email: dto.email?.trim() || null,
        preferences: dto.preferences?.trim() || null,
        isRider: dto.isRider,
        isPayer: dto.isPayer,
        isLead: false,
      };
      const client = existing
        ? await tx.client.update({ where: { id: existing.id }, data })
        : await tx.client.create({ data });
      let lessonId: string | undefined;
      if (dto.lesson) {
        if (!this.lessons) throw new ServiceUnavailableException('Сервис занятий недоступен');
        const { horseId, ...lessonInput } = dto.lesson;
        const lesson = await this.lessons.createLesson({ ...lessonInput, serviceId: serviceId!,
          participants: [{ clientId: client.id, horseId }] }, tx, actor);
        lessonId = lesson.id;
      }
      await tx.leadRequest.update({
        where: { id },
        data: { status: LeadRequestStatus.ACCEPTED, clientId: client.id, processedAt: new Date() },
      });
      return { success: true as const, client, ...(lessonId ? { lessonId } : {}),
        message: lessonId ? 'Клиент создан, занятие назначено' : 'Клиент создан' };
    });
  }

  async reject(id: string) {
    const lead = await this.prisma.leadRequest.findUnique({ where: { id }, select: { id: true, status: true } });
    if (!lead) throw new NotFoundException('Заявка не найдена');
    if (lead.status !== LeadRequestStatus.PENDING) throw new BadRequestException('Заявка уже обработана');
    const changed = await this.prisma.leadRequest.updateMany({
      where: { id, status: LeadRequestStatus.PENDING },
      data: { status: LeadRequestStatus.REJECTED, processedAt: new Date() },
    });
    if (changed.count !== 1) throw new BadRequestException('Заявка уже обработана');
    return { success: true as const, message: 'Заявка отклонена' };
  }

  private async notifyAdministrator(tx: Prisma.TransactionClient, leadId: string, dto: CreateLeadDto, source: 'LANDING' | 'VK'): Promise<void> {
    const settings = await readNotificationSettings(tx);
    if (!notificationRule(settings, 'adminLead').enabled) return;
    const service = dto.serviceId ? await tx.service.findUnique({ where: { id: dto.serviceId }, select: { title: true, name: true } }) : null;
    const name = dto.direction?.trim() || service?.title || service?.name;
    const message = source === 'LANDING'
      ? `🔔 Новая заявка с сайта!\n• Имя: ${dto.firstName}\n• Телефон: ${dto.phone}\n• Направление: ${name || 'Не указано'}\n• Источник: Лендинг`
      : `🐎 Новая заявка: ${dto.firstName}, ${dto.phone}, ${name || 'Услуга не выбрана'}`;
    if (!await queueClubAdministrators(tx, settings, 'adminLead', leadId, message)) {
      this.logger.warn({ event: 'lead_notification_skipped', leadId, reason: 'no_admin_recipients',
        message: 'У администраторов нет привязанного канала доставки.' });
    }
  }

  private async retrySerializable<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.prisma.$transaction(operation, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 5000, timeout: 10000 });
      } catch (error: unknown) {
        if (attempt < 3 && error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) continue;
        throw error;
      }
    }
  }
}
