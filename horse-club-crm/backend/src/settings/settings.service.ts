import { paymentSettingsSelect, readPaymentSettings } from '../payments/payment-channels';
import type { UpdatePaymentMethodsDto } from './dto/update-payment-methods.dto';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { UpdateClubScheduleDto } from './dto/update-club-schedule.dto';
import { scheduleWeekDays } from './club-schedule';
import type { UpdateNotificationsDto } from './dto/update-notifications.dto';
import { isNotificationEvent, isNotificationRule, legacyNotificationFlags, notificationRules } from './notification-rules';
import { linkedAdministrator } from './club-notifications';
import type { UpdateStallRiskDto } from './dto/update-stall-risk.dto';
import type { UpdateClubBrandingDto } from './dto/update-club-branding.dto';

const SCHEDULE_ID = 1;

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  getPaymentMethods() { return readPaymentSettings(this.prisma); }

  updatePaymentMethods(dto: UpdatePaymentMethodsDto) {
    if (!(dto.enableCash || dto.enableCardTransfer || dto.enableTerminal || dto.enableBankAccount)) {
      throw new BadRequestException('Оставьте включённым хотя бы один способ оплаты');
    }
    return this.prisma.clubPaymentSettings.upsert({ where: { id: 1 }, create: { id: 1, ...dto }, update: dto, select: paymentSettingsSelect });
  }

  getStallRisk() {
    return this.prisma.clubSchedule.upsert({ where: { id: 1 }, create: { id: 1 }, update: {},
      select: { stallRiskAdjacent: true, stallRiskOpposite: true } });
  }

  updateStallRisk(dto: UpdateStallRiskDto) {
    return this.prisma.clubSchedule.upsert({ where: { id: 1 }, create: { id: 1, ...dto }, update: dto,
      select: { stallRiskAdjacent: true, stallRiskOpposite: true } });
  }

  async getClubBranding() {
    return await this.prisma.clubBranding.findUnique({ where: { id: 1 }, select: { logoUrl: true } }) ?? { logoUrl: null };
  }

  updateClubBranding({ logoUrl }: UpdateClubBrandingDto) {
    return this.prisma.clubBranding.upsert({ where: { id: 1 }, create: { logoUrl }, update: { logoUrl }, select: { logoUrl: true } });
  }

  async getSchedule() {
    const schedule = await this.prisma.clubSchedule.upsert({
      where: { id: SCHEDULE_ID },
      update: {},
      create: { id: SCHEDULE_ID },
    });
    return { ...schedule, weekDays: scheduleWeekDays(schedule) };
  }

  async updateSchedule(dto: UpdateClubScheduleDto) {
    const current = await this.getSchedule();
    const openTime = dto.openTime ?? current.openTime;
    const closeTime = dto.closeTime ?? current.closeTime;
    if (openTime >= closeTime) {
      throw new BadRequestException('Время открытия должно быть раньше времени закрытия');
    }
    if (dto.weekDays && (dto.openTime !== undefined || dto.closeTime !== undefined || dto.daysOfWeekOff !== undefined))
      throw new BadRequestException('Передайте недельный график или прежние поля, без смешивания');
    const weekDays = dto.weekDays ?? current.weekDays.map(day => ({ ...day,
      openTime: dto.openTime ?? day.openTime, closeTime: dto.closeTime ?? day.closeTime,
      isWorkingDay: dto.daysOfWeekOff ? !dto.daysOfWeekOff.includes(day.dayOfWeek % 7) : day.isWorkingDay,
    }));
    if (new Set(weekDays.map(day => day.dayOfWeek)).size !== 7 || weekDays.some(day => day.openTime >= day.closeTime))
      throw new BadRequestException('Укажите все семь дней; закрытие должно быть позже открытия');
    weekDays.sort((a, b) => a.dayOfWeek - b.dayOfWeek);
    const working = weekDays.filter(day => day.isWorkingDay);
    const hours = working.length ? working : weekDays;
    const saved = await this.prisma.clubSchedule.update({
      where: { id: SCHEDULE_ID },
      data: {
        openTime: hours.map(day => day.openTime).sort()[0],
        closeTime: hours.map(day => day.closeTime).sort().at(-1),
        daysOfWeekOff: weekDays.filter(day => !day.isWorkingDay).map(day => day.dayOfWeek % 7).sort((a, b) => a - b),
        weekDays: weekDays.map(day => ({ ...day })),
      },
    });
    return { ...saved, weekDays: scheduleWeekDays(saved) };
  }

  async getNotifications() {
    const settings = await this.prisma.clubNotificationSettings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });
    return { ...settings, eventRules: notificationRules(settings) };
  }

  async updateNotifications(dto: UpdateNotificationsDto) {
    const current = await this.getNotifications();
    const { eventRules, ...fields } = dto;
    const rules = current.eventRules;
    for (const [event, enabled] of Object.entries(legacyNotificationFlags(rules))) {
      if (isNotificationEvent(event)) rules[event].enabled = (fields as Record<string, unknown>)[event] as boolean | undefined ?? enabled;
    }
    for (const [event, rule] of Object.entries(eventRules ?? {})) {
      if (!isNotificationEvent(event) || !isNotificationRule(rule)) throw new BadRequestException('Некорректная настройка события уведомления');
      rules[event] = rule;
    }
    const recipients = dto.adminRecipientIds ?? current.adminRecipientIds;
    if (rules.adminDigest.enabled || rules.adminVet.enabled) {
      if (!recipients.length) throw new BadRequestException('Выберите получателей сводки и ветеринарных напоминаний');
      if (await this.prisma.user.count({ where: { ...linkedAdministrator, id: { in: recipients } } }) !== recipients.length)
        throw new BadRequestException('Выберите активных администраторов с привязанным VK или Telegram');
    }
    try {
      const saved = await this.prisma.clubNotificationSettings.update({ where: { id: 1, updatedAt: current.updatedAt },
        data: { ...fields, ...legacyNotificationFlags(rules), eventRules: rules } });
      return { ...saved, eventRules: rules };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025')
        throw new ConflictException('Настройки уведомлений изменились. Обновите страницу и повторите сохранение.');
      throw error;
    }
  }

  notificationRecipients() {
    return this.prisma.user.findMany({ where: linkedAdministrator, select: { id: true, email: true }, orderBy: { email: 'asc' } });
  }
}
