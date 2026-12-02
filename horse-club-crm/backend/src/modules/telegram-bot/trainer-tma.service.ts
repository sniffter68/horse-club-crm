import { isAdministrativeRole } from '../../auth/administrative-role';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { JwtService } from '@nestjs/jwt';
import { DateTime } from 'luxon';
import type { AuthUser } from '../../auth/auth.types';
import { BookingsService } from '../../bookings/bookings.service';
import { requiredHorseAnimalType } from '../../services/pony-service';
import { LessonsService } from '../../lessons/lessons.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ModuleAccessService } from '../../settings/module-access.service';
import { validateTelegramInitData } from './telegram-init-data';
import type { TrainerTmaHorseDto, TrainerTmaStatusDto } from './trainer-tma.dto';
import { TmaBookingService } from './tma-booking.service';
import { resolveTelegramBotToken, telegramClientWhere } from './telegram-config';

export enum TmaRole { ADMIN = 'ADMIN', TRAINER = 'TRAINER', CLIENT = 'CLIENT', STAFF = 'STAFF', UNLINKED_CLIENT = 'UNLINKED_CLIENT' }
export type TmaBootstrapResponse =
  | { role: TmaRole.UNLINKED_CLIENT; needsPhoneLink: true }
  | { role: TmaRole.CLIENT; token: string | null; user: { telegramId: string; firstName: string };
      client: { id: string; name: string; firstName: string; lastName: string; phone: string | null };
      clientId: string | null; clientName: string | null;
      activeMembership: Awaited<ReturnType<TmaBookingService['dashboard']>>['membership'];
      nextLesson: Awaited<ReturnType<TmaBookingService['dashboard']>>['nextBooking'] }
  | { role: TmaRole.TRAINER; token: string; trainerId: string; user: { id: string; name: string }; accessLevel: 'FULL' | 'READ_ONLY' }
  | { role: TmaRole.ADMIN | TmaRole.STAFF; token: string; trainerId: string | null; user: { id: string; name: string }; accessLevel: 'FULL' | 'READ_ONLY' };

export const TRAINER_TMA_AUDIENCE = 'trainer-tma';
export interface TrainerTmaActor extends AuthUser { telegramUserId?: string; vkUserId?: string; trainerId: string | null }

@Injectable()
export class TrainerTmaService {
  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService,
    private readonly access: ModuleAccessService, private readonly lessons: LessonsService,
    private readonly bookings: BookingsService, private readonly clientBookings: TmaBookingService) {}

  private async linkedUser(telegramUserId: string) {
    const user = await this.prisma.user.findUnique({ where: { telegramUserId }, include: { trainer: true, staffProfile: true } });
    const linked = user ?? await this.prisma.user.findFirst({ where: { telegramUserId: null, trainer: { telegramId: telegramUserId } }, include: { trainer: true, staffProfile: true } });
    if (!linked) return null;
    if (!linked.crmAccess || linked.staffProfile?.isActive === false || (linked.role === Role.TRAINER && (!linked.trainerId || !linked.trainer?.isActive)))
      throw new ForbiddenException('Доступ тренера отключён или карточка тренера не привязана');
    return linked;
  }

  async bootstrap(initData: string): Promise<TmaBootstrapResponse> {
    const botToken = await resolveTelegramBotToken(this.prisma);
    if (!botToken) throw new ServiceUnavailableException('Telegram Mini App временно недоступен');
    const identity = validateTelegramInitData(initData, botToken);
    // A directly linked User takes precedence over the legacy Trainer binding.
    const direct = await this.prisma.user.findUnique({ where: { telegramUserId: identity.telegramUserId }, include: { trainer: true, staffProfile: true } });
    const candidate = direct ?? await this.prisma.user.findFirst({ where: { telegramUserId: null, trainer: { telegramId: identity.telegramUserId } }, include: { trainer: true, staffProfile: true } });
    if (!candidate) {
      const settings = await this.prisma.clubModuleSettings.findUnique({ where: { module: 'SCHEDULE' } });
      if (settings?.isEnabled === false) throw new ForbiddenException('Онлайн-запись временно отключена');
      // Client/User IDs are String in Prisma; Trainer retains the legacy telegramId field.
      const client = await this.prisma.client.findFirst({ where: { ...telegramClientWhere(identity.telegramUserId), deletedAt: null },
        select: { id: true, name: true, firstName: true, lastName: true, phone: true, deletedAt: true } });
      const linked = client && !client.deletedAt ? client : null;
      if (!linked) return { role: TmaRole.UNLINKED_CLIENT, needsPhoneLink: true };
      const dashboard = linked ? await this.clientBookings.dashboard(linked.id) : null;
      const clientToken = linked ? await this.jwt.signAsync({ sub: linked.id, telegramUserId: identity.telegramUserId, tokenType: 'client-tma' }, { audience: 'client-tma', expiresIn: '1h' }) : null;
      return { role: TmaRole.CLIENT, token: clientToken, client: { id: linked.id, name: linked.name, firstName: linked.firstName, lastName: linked.lastName, phone: linked.phone }, user: { telegramId: identity.telegramUserId, firstName: identity.firstName },
        clientId: linked?.id ?? null, clientName: linked?.name ?? null,
        activeMembership: dashboard?.membership ?? null, nextLesson: dashboard?.nextBooking ?? null };
    }
    const user = await this.linkedUser(identity.telegramUserId);
    if (!user) throw new UnauthorizedException('Привязка Telegram изменена. Повторите вход');
    const permission = (await this.access.forRole(user.role)).find(row => row.module === 'SCHEDULE');
    if (!permission?.isEnabled || permission.accessLevel === 'HIDDEN') throw new ForbiddenException('Расписание недоступно для вашей роли');
    const token = await this.jwt.signAsync({ sub: user.id, tokenType: 'trainer-tma',
      telegramUserId: identity.telegramUserId, authVersion: String(user.tokenVersion) },
    { audience: TRAINER_TMA_AUDIENCE, expiresIn: '1h' });
    const profile = { id: user.id, name: user.staffProfile?.fullName || user.trainer?.name || user.trainer?.fullName || identity.firstName };
    const trainerId = user.trainer?.isActive ? user.trainerId : null;
    if (!isAdministrativeRole(user.role) && !user.trainerId) return { role: TmaRole.STAFF, token, trainerId: null, user: profile, accessLevel: permission.accessLevel };
    return isAdministrativeRole(user.role)
      ? { role: TmaRole.ADMIN, token, trainerId, user: profile, accessLevel: 'FULL' }
      : { role: TmaRole.TRAINER, token, trainerId: user.trainerId!, user: profile, accessLevel: permission.accessLevel };
  }

  async authenticate(initData: string) {
    const result = await this.bootstrap(initData);
    if (result.role === TmaRole.CLIENT || result.role === TmaRole.UNLINKED_CLIENT) return { authenticated: false as const, reason: 'NOT_LINKED' as const };
    return { authenticated: true as const, access_token: result.token,
      trainer: { trainerId: result.trainerId, name: result.user.name }, accessLevel: result.accessLevel };
  }

  async session(token: string): Promise<TrainerTmaActor> {
    let payload: unknown;
    try { payload = await this.jwt.verifyAsync<object>(token, { audience: TRAINER_TMA_AUDIENCE, algorithms: ['HS256'] }); }
    catch { throw new UnauthorizedException('Сессия истекла. Откройте приложение заново'); }
    // VK uses the same scoped Mini App endpoints, with its own live identity binding.
    if (payload && typeof payload === 'object' && 'tokenType' in payload && payload.tokenType === 'trainer-tma'
      && 'vkUserId' in payload && typeof payload.vkUserId === 'string' && /^[1-9]\d{0,15}$/.test(payload.vkUserId)
      && 'sub' in payload && 'authVersion' in payload) {
      const vkUserId = payload.vkUserId;
      const user = await this.prisma.user.findFirst({ where: { OR: [{ vkUserId: BigInt(vkUserId) }, { vkId: vkUserId }, { trainer: { vkId: BigInt(vkUserId) } }] }, include: { trainer: true, staffProfile: true } });
      if (!user || user.id !== payload.sub || !user.crmAccess || String(user.tokenVersion) !== payload.authVersion
        || user.staffProfile?.isActive === false || user.trainer?.isActive === false
        || (user.role === Role.TRAINER && (!user.trainerId || !user.trainer?.isActive))) throw new UnauthorizedException('Сессия отозвана');
      return { id: user.id, email: user.email, role: user.role, trainerId: user.trainer?.isActive ? user.trainerId : null, vkUserId };
    }
    if (!payload || typeof payload !== 'object' || !('tokenType' in payload) || payload.tokenType !== 'trainer-tma'
      || !('telegramUserId' in payload) || typeof payload.telegramUserId !== 'string'
      || !('sub' in payload) || !('authVersion' in payload)) throw new UnauthorizedException('Недействительная сессия');
    const user = await this.linkedUser(payload.telegramUserId);
    if (!user || user.id !== payload.sub || String(user.tokenVersion) !== payload.authVersion)
      throw new UnauthorizedException('Сессия отозвана');
    return { id: user.id, email: user.email, role: user.role, trainerId: user.trainer?.isActive ? user.trainerId : null, telegramUserId: payload.telegramUserId };
  }

  async schedule(actor: TrainerTmaActor, date: string, all = false) {
    if (all && actor.role === Role.TRAINER) throw new ForbiddenException('Доступно только администратору');
    if (!all && !actor.trainerId) throw new ForbiddenException('Карточка тренера не привязана');
    const day = DateTime.fromISO(date, { zone: 'Europe/Moscow' });
    if (!day.isValid || day.toISODate() !== date) throw new BadRequestException('Некорректная дата');
    const lessons = await this.prisma.lesson.findMany({ where: { ...(all ? {} : { trainerId: actor.trainerId! }),
      // Retain cancelled rows in the trainer's day, including soft-deleted cancellations.
      OR: [{ deletedAt: null }, { status: 'CANCELLED' }],
      startTime: { gte: day.startOf('day').toJSDate(), lt: day.plus({ days: 1 }).startOf('day').toJSDate() } },
      orderBy: [{ startTime: 'asc' }, { id: 'asc' }],
      select: { id: true, startTime: true, endTime: true, status: true, trainer: { select: { name: true, fullName: true } }, service: { select: { title: true, name: true } },
        bookings: { orderBy: { id: 'asc' }, select: { id: true, cancellationReason: true,
          client: { select: { name: true, firstName: true, lastName: true } }, horse: { select: { id: true, name: true } } } } } });
    return lessons.map(lesson => ({ id: lesson.id, startTime: lesson.startTime, endTime: lesson.endTime, status: lesson.status,
      serviceName: lesson.service.title || lesson.service.name,
      requiredHorseAnimalType: requiredHorseAnimalType(lesson.service),
      trainerName: lesson.trainer?.name || lesson.trainer?.fullName || '',
      clientName: lesson.bookings.map(b => b.client.name || `${b.client.firstName} ${b.client.lastName}`).join(', '),
      horseId: lesson.bookings.length === 1 ? lesson.bookings[0].horse?.id ?? null : null,
      horseName: lesson.bookings.map(b => b.horse?.name).filter(Boolean).join(', ') || null,
      notes: lesson.bookings.map(b => b.cancellationReason).filter(Boolean).join('; ') || null,
      participants: lesson.bookings.map(b => ({ bookingId: b.id, clientName: b.client.name || `${b.client.firstName} ${b.client.lastName}`,
        horseId: b.horse?.id ?? null, horseName: b.horse?.name ?? null })) }));
  }

  private async ownLesson(actor: TrainerTmaActor, id: string) {
    const lesson = await this.prisma.lesson.findUnique({ where: { id }, include: { bookings: { select: { id: true } } } });
    if (!lesson || (lesson.deletedAt && lesson.status !== 'CANCELLED')) throw new NotFoundException('Занятие не найдено');
    if (!isAdministrativeRole(actor.role) && lesson.trainerId !== actor.trainerId) await this.lessons.assertLessonManagement(actor, lesson.trainerId);
    return lesson;
  }

  async status(actor: TrainerTmaActor, id: string, dto: TrainerTmaStatusDto) {
    await this.ownLesson(actor, id);
    // No cash decisions in TMA: paid cancellations require the existing CRM refund flow.
    await this.lessons.updateLessonStatus(id, dto.status, {}, actor, { reason: dto.reason }, actor.telegramUserId, undefined, dto.status === 'CANCELLED');
    return { updated: true };
  }

  async horse(actor: TrainerTmaActor, id: string, dto: TrainerTmaHorseDto) {
    const lesson = await this.ownLesson(actor, id);
    const bookingId = dto.bookingId ?? (lesson.bookings.length === 1 ? lesson.bookings[0].id : undefined);
    if (!bookingId || !lesson.bookings.some(b => b.id === bookingId)) throw new BadRequestException('Выберите участника занятия');
    await this.bookings.replaceHorse(bookingId, dto.horseId, 'Замена тренером через Telegram', actor, actor.telegramUserId);
    return { updated: true };
  }

  horses() {
    return this.prisma.horse.findMany({ where: { deletedAt: null, status: 'active', healthStatus: 'HEALTHY', isUnavailable: false },
      orderBy: [{ name: 'asc' }, { id: 'asc' }], select: { id: true, name: true, animalType: true } });
  }

  reschedule(actor: TrainerTmaActor, id: string, dto: import('./trainer-tma.dto').TrainerTmaRescheduleDto) {
    return this.lessons.moveScheduledLesson(id, dto, actor).then(row => ({ id: row.id, startTime: row.startTime }));
  }

  managementDetails(actor: TrainerTmaActor, id: string) { return this.lessons.lessonManagementDetails(id, actor); }

  rescheduleSlots(actor: TrainerTmaActor, id: string, query: import('./trainer-tma.dto').TrainerTmaRescheduleQuery) {
    return this.lessons.rescheduleSlots(id, query, actor);
  }
}
