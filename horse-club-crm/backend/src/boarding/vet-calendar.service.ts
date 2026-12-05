import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DateTime } from 'luxon';
import { PrismaService } from '../prisma/prisma.service';
import type { CompleteVetEventDto, CreateVetEventDto, VetQueryDto } from './boarding.dto';
import { serializable } from './boarding.service';
import { applyCastration } from './vet-horse-sex';
import { clubDate, clubDay, nextVetDate, vetStatus, VET_ZONE } from './vet-dates';
import { applyProcedureQuarantine, procedureNextDate, procedureReminderAt, procedureWorkPause, resolveVetProcedure, vetEventType, vetRecordType } from './vet-procedure';

export { vetStatus } from './vet-dates';
const source = { title: true, templateId: true, intervalDays: true, reminderDays: true, autoSchedule: true, quarantineDays: true } satisfies Prisma.VetRecordSelect;
const include = {
  horse: { select: { id: true, name: true, status: true, healthStatus: true, quarantineUntil: true } },
  sourceVetRecord: { select: source },
  predecessor: { select: { sourceVetRecord: { select: { title: true, type: true,
    procedure: { select: { id: true, workPauseDays: true } },
  } }, sourceHealthLogId: true, procedureTitle: true } },
  followup: { select: { id: true, eventDate: true, status: true } },
} satisfies Prisma.VetEventInclude;

function calendarEntry(event: Prisma.VetEventGetPayload<{ include: typeof include }>, now: Date) {
  const { sourceVetRecord, predecessor, followup, ...entry } = event;
  return { ...entry, ...sourceVetRecord, status: vetStatus(event, now),
    reminderActive: event.status !== 'completed' && event.reminderAt != null && event.reminderAt <= now,
    title: sourceVetRecord?.title ?? predecessor?.sourceVetRecord?.title ?? event.procedureTitle ?? predecessor?.procedureTitle,
    source: sourceVetRecord || predecessor?.sourceVetRecord ? 'record'
      : event.sourceHealthLogId || predecessor?.sourceHealthLogId ? 'healthLog' : 'calendar',
    followup: followup ? { ...followup, status: vetStatus(followup, now) } : null };
}

@Injectable()
export class VetCalendarService {
  constructor(private readonly prisma: PrismaService) {}
  async list(query: VetQueryDto, upcoming = false) {
    const now = new Date();
    const today = clubDay(now);
    const from = query.from ? clubDate(query.from) : undefined;
    const to = query.to ? (/^\d{4}-\d{2}-\d{2}$/.test(query.to)
      ? DateTime.fromISO(query.to, { zone: VET_ZONE }).endOf('day').toJSDate() : clubDate(query.to)) : undefined;
    if (from && to && from > to) throw new BadRequestException('Начало периода должно быть раньше окончания');
    const horizon = query.withinDays ?? (upcoming ? 14 : undefined);
    const where: Prisma.VetEventWhereInput = {
      horseId: query.horseId, type: query.type, horse: { deletedAt: null },
      status: query.status === 'completed' ? 'completed' : upcoming || query.status ? { not: 'completed' } : undefined,
      eventDate: { gte: from, lte: to },
      AND: [
        ...(query.status === 'overdue' ? [{ eventDate: { lt: today.toJSDate() } }] : []),
        ...(query.status === 'scheduled' ? [{ eventDate: { gte: today.toJSDate() } }] : []),
        ...(horizon !== undefined ? [{ OR: [
          { eventDate: { lt: today.plus({ days: horizon + 1 }).toJSDate() } },
          { reminderAt: { lte: now } },
        ] }] : []),
      ],
    };
    const [data, total] = await this.prisma.$transaction([
      this.prisma.vetEvent.findMany({ where, include, orderBy: [{ eventDate: upcoming || query.status === 'scheduled' ? 'asc' : 'desc' }, { id: 'asc' }], skip: query.offset, take: query.limit }),
      this.prisma.vetEvent.count({ where }),
    ]);
    return { data: data.map(event => calendarEntry(event, now)), total };
  }
  async create(dto: CreateVetEventDto, author?: string, canWriteRecords = true) {
    const eventDate = clubDate(dto.eventDate);
    if (dto.status === 'completed' && eventDate > new Date()) throw new BadRequestException('Выполненная процедура не может быть в будущем');
    return serializable(this.prisma, async tx => {
      await this.lockHorse(tx, dto.horseId);
      const { template, settings } = await resolveVetProcedure(tx, dto);
      const type = dto.type ?? (template && vetEventType(template.type));
      if (!type) throw new BadRequestException('Укажите тип процедуры');
      const completed = dto.status === 'completed';
      if (completed && template && !canWriteRecords) throw new ForbiddenException('У вашей роли нет доступа к созданию ветзаписи');
      const nextDueDate = procedureNextDate(eventDate, dto.nextDueDate, completed ? settings.intervalDays : null, null);
      if (completed) {
        await applyCastration(tx, dto.horseId, type);
        await applyProcedureQuarantine(tx, dto.horseId, eventDate, settings.quarantineDays);
      }
      if (completed && template) {
        const specialist = dto.performedBy?.trim();
        if (!author || !specialist) throw new BadRequestException('Укажите специалиста, выполнившего процедуру');
        const record = await tx.vetRecord.create({ data: {
          ...settings, horseId: dto.horseId, type: vetRecordType(type), title: template.title, performedAt: eventDate,
          nextDueAt: nextDueDate, vetName: specialist, notes: dto.notes?.trim() || null, createdById: author,
        } });
        return calendarEntry(await tx.vetEvent.findUniqueOrThrow({ where: { id: record.id }, include }), new Date());
      }
      const event = await tx.vetEvent.create({ data: { ...dto, ...settings, type, procedureTitle: template?.title,
        status: completed ? 'completed' : 'scheduled', eventDate, nextDueDate, skipNextDate: !completed && dto.nextDueDate === null,
        notes: dto.notes?.trim() || null, performedBy: dto.performedBy?.trim() || null }, include });
      if (event.status === 'completed') await this.followup(tx, event);
      return calendarEntry(event, new Date());
    });
  }
  async complete(id: string, dto: CompleteVetEventDto, author?: string, canWriteRecords = true) {
    return serializable(this.prisma, async tx => {
      const initial = await tx.vetEvent.findUnique({ where: { id } });
      if (!initial) throw new NotFoundException('Процедура не найдена');
      await this.lockHorse(tx, initial.horseId);
      await tx.$queryRaw`SELECT "id" FROM "VetEvent" WHERE "id"=${id}::uuid FOR UPDATE`;
      const current = await tx.vetEvent.findUniqueOrThrow({ where: { id }, include });
      if (current.status === 'completed') return calendarEntry(current, new Date());
      const eventDate = new Date();
      const previous = current.predecessor?.sourceVetRecord;
      const { template, settings, changedTemplate } = await resolveVetProcedure(tx, dto, current);
      const type = template ? vetEventType(template.type) : current.type;
      const planned = current.nextDueDate && current.nextDueDate > eventDate ? current.nextDueDate : null;
      const savedDate = current.skipNextDate ? null : planned?.toISOString();
      const explicit = dto.nextDueDate !== undefined ? dto.nextDueDate : !changedTemplate ? savedDate : undefined;
      const legacy = previous && !settings.templateId && dto.intervalDays !== null ? nextVetDate(previous.type, eventDate) : null;
      const nextDueDate = procedureNextDate(eventDate, explicit, settings.intervalDays, legacy);
      const title = template?.title ?? previous?.title ?? current.procedureTitle;
      if (title && !canWriteRecords) throw new ForbiddenException('У вашей роли нет доступа к созданию ветзаписи');
      await applyCastration(tx, current.horseId, type);
      await applyProcedureQuarantine(tx, current.horseId, eventDate, settings.quarantineDays, eventDate);
      if (title) {
        const specialist = dto.performedBy?.trim() || current.performedBy;
        if (!author || !specialist) throw new BadRequestException('Укажите специалиста, выполнившего процедуру');
        const procedure = changedTemplate ? null : previous?.procedure;
        // The record projection promotes this appointment in place, retaining its predecessor.
        await tx.vetRecord.create({ data: { ...settings, id, horseId: current.horseId,
          title, type: vetRecordType(type),
          procedureId: procedure?.id,
          workPauseUntil: procedure?.workPauseDays == null ? undefined : procedureWorkPause(eventDate, procedure.workPauseDays),
          performedAt: eventDate, nextDueAt: nextDueDate, vetName: specialist, notes: dto.notes?.trim() || current.notes, createdById: author } });
        return calendarEntry(await tx.vetEvent.findUniqueOrThrow({ where: { id }, include }), eventDate);
      }
      const event = await tx.vetEvent.update({ where: { id }, data: { ...settings, type, procedureTitle: template?.title, status: 'completed', eventDate,
        nextDueDate, performedBy: dto.performedBy?.trim() || current.performedBy,
        notes: dto.notes?.trim() || current.notes }, include });
      await this.followup(tx, event);
      return calendarEntry(event, eventDate);
    });
  }
  private async lockHorse(tx: Prisma.TransactionClient, id: string) {
    await tx.$queryRaw`SELECT "id" FROM "Horse" WHERE "id"=${id}::uuid FOR UPDATE`;
    if (!await tx.horse.findUnique({ where: { id }, select: { id: true } })) throw new NotFoundException('Лошадь не найдена');
  }
  private async followup(tx: Prisma.TransactionClient, event: Prisma.VetEventGetPayload<{ include: typeof include }>) {
    if (!event.nextDueDate || !event.autoSchedule) return;
    const data = {
      horseId: event.horseId, type: event.type, eventDate: event.nextDueDate,
      templateId: event.templateId, procedureTitle: event.procedureTitle,
      intervalDays: event.intervalDays, reminderDays: event.reminderDays, quarantineDays: event.quarantineDays,
      reminderAt: procedureReminderAt(event.nextDueDate, event.reminderDays),
    };
    await tx.vetEvent.upsert({ where: { predecessorId: event.id }, update: {}, create: { ...data, predecessorId: event.id } });
  }
}
