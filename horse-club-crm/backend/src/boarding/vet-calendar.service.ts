import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DateTime } from 'luxon';
import { PrismaService } from '../prisma/prisma.service';
import type { CompleteVetEventDto, CreateVetEventDto, VetQueryDto } from './boarding.dto';
import { serializable } from './boarding.service';
import { applyCastration } from './vet-horse-sex';
import { clubDate, clubDay, nextVetDate, vetStatus, VET_ZONE } from './vet-dates';

export { vetStatus } from './vet-dates';
const source = { title: true, type: true } satisfies Prisma.VetRecordSelect;
const include = {
  horse: { select: { id: true, name: true, status: true, healthStatus: true, quarantineUntil: true } },
  sourceVetRecord: { select: source },
  predecessor: { select: { sourceVetRecord: { select: source }, sourceHealthLogId: true } },
  followup: { select: { id: true, eventDate: true, status: true } },
} satisfies Prisma.VetEventInclude;

function calendarEntry(event: Prisma.VetEventGetPayload<{ include: typeof include }>, now: Date) {
  const { sourceVetRecord, predecessor, followup, ...entry } = event;
  return { ...entry, status: vetStatus(event, now), title: sourceVetRecord?.title ?? predecessor?.sourceVetRecord?.title,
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
        ...(horizon !== undefined ? [{ eventDate: { lt: today.plus({ days: horizon + 1 }).toJSDate() } }] : []),
      ],
    };
    const [data, total] = await this.prisma.$transaction([
      this.prisma.vetEvent.findMany({ where, include, orderBy: [{ eventDate: upcoming || query.status === 'scheduled' ? 'asc' : 'desc' }, { id: 'asc' }], skip: query.offset, take: query.limit }),
      this.prisma.vetEvent.count({ where }),
    ]);
    return { data: data.map(event => calendarEntry(event, now)), total };
  }
  async create(dto: CreateVetEventDto) {
    const eventDate = clubDate(dto.eventDate);
    const nextDueDate = dto.nextDueDate ? clubDate(dto.nextDueDate) : null;
    this.validateNext(nextDueDate, eventDate);
    if (dto.status === 'completed' && eventDate > new Date()) throw new BadRequestException('Выполненная процедура не может быть в будущем');
    return serializable(this.prisma, async tx => {
      await this.lockHorse(tx, dto.horseId);
      if (dto.status === 'completed') await applyCastration(tx, dto.horseId, dto.type);
      const event = await tx.vetEvent.create({ data: { ...dto, status: dto.status === 'completed' ? 'completed' : 'scheduled', eventDate, nextDueDate,
        notes: dto.notes?.trim() || null, performedBy: dto.performedBy?.trim() || null }, include });
      if (event.status === 'completed') await this.followup(tx, event);
      return { ...event, status: vetStatus(event, new Date()) };
    });
  }
  async complete(id: string, dto: CompleteVetEventDto, author?: string) {
    return serializable(this.prisma, async tx => {
      const initial = await tx.vetEvent.findUnique({ where: { id } });
      if (!initial) throw new NotFoundException('Процедура не найдена');
      await this.lockHorse(tx, initial.horseId);
      await tx.$queryRaw`SELECT "id" FROM "VetEvent" WHERE "id"=${id}::uuid FOR UPDATE`;
      const current = await tx.vetEvent.findUniqueOrThrow({ where: { id }, include });
      if (current.status === 'completed') return current;
      const eventDate = new Date();
      const previous = current.predecessor?.sourceVetRecord;
      const planned = current.nextDueDate && current.nextDueDate > eventDate ? current.nextDueDate : null;
      const nextDueDate = dto.nextDueDate === undefined ? planned ?? (previous ? nextVetDate(previous.type, eventDate) : null)
        : dto.nextDueDate === null ? null : clubDate(dto.nextDueDate);
      this.validateNext(nextDueDate, eventDate);
      await applyCastration(tx, current.horseId, current.type);
      if (previous) {
        const specialist = dto.performedBy?.trim() || current.performedBy;
        if (!author || !specialist) throw new BadRequestException('Укажите специалиста, выполнившего процедуру');
        // The record projection promotes this appointment in place, retaining its predecessor.
        await tx.vetRecord.create({ data: { id, horseId: current.horseId, title: previous.title, type: previous.type,
          performedAt: eventDate, nextDueDate, specialist, notes: dto.notes?.trim() || current.notes, createdById: author } });
        return calendarEntry(await tx.vetEvent.findUniqueOrThrow({ where: { id }, include }), eventDate);
      }
      const event = await tx.vetEvent.update({ where: { id }, data: { status: 'completed', eventDate,
        nextDueDate, performedBy: dto.performedBy?.trim() || current.performedBy,
        notes: dto.notes?.trim() || current.notes }, include });
      await this.followup(tx, event);
      return event;
    });
  }
  private validateNext(next: Date | null, date: Date) {
    if (next && next <= date) throw new BadRequestException('Следующая процедура должна быть позже выполненной');
  }
  private async lockHorse(tx: Prisma.TransactionClient, id: string) {
    await tx.$queryRaw`SELECT "id" FROM "Horse" WHERE "id"=${id}::uuid FOR UPDATE`;
    if (!await tx.horse.findUnique({ where: { id }, select: { id: true } })) throw new NotFoundException('Лошадь не найдена');
  }
  private async followup(tx: Prisma.TransactionClient, event: { id: string; horseId: string; type: Prisma.VetEventCreateInput['type']; nextDueDate: Date | null }) {
    if (event.nextDueDate) await tx.vetEvent.upsert({ where: { predecessorId: event.id }, update: {}, create: {
      horseId: event.horseId, type: event.type, eventDate: event.nextDueDate, predecessorId: event.id, status: 'scheduled',
    } });
  }
}
