import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, VetRecordType } from '@prisma/client';
import { DateTime } from 'luxon';
import { PrismaService } from '../prisma/prisma.service';
import { serializable } from './boarding.service';
import { applyCastration } from './vet-horse-sex';
import { clubDate, clubDay, nextVetDate, vetDueStatus, vetStatus, VET_ZONE as zone } from './vet-dates';
import { BatchVetRecordDto, CreateVetRecordDto, HorseHealthDto, UpdateVetRecordDto, VetRecordQueryDto } from './vet-record.dto';

export { nextVetDate, vetDueStatus, VET_INTERVALS } from './vet-dates';
const horse = { select: { id: true, name: true, healthStatus: true, quarantineUntil: true } } satisfies Prisma.HorseDefaultArgs;
const include = { horse, createdBy: { select: { id: true, email: true } },
  calendarEvent: { select: { followup: { select: { id: true, eventDate: true, status: true } } } },
} satisfies Prisma.VetRecordInclude;

function recordReminder(record: Prisma.VetRecordGetPayload<{ include: typeof include }>, now: Date) {
  const { calendarEvent, ...entry } = record;
  const followup = calendarEvent?.followup;
  return { ...entry, followupId: followup?.id,
    dueStatus: followup?.status === 'completed' ? 'completed' : followup ? vetDueStatus(followup.eventDate, now)
      : entry.nextDueDate ? 'superseded' : 'none' };
}

@Injectable()
export class VetRecordService {
  constructor(private readonly prisma: PrismaService) {}
  async list(query: VetRecordQueryDto) {
    const from = query.from ? clubDate(query.from) : undefined;
    const to = query.to ? /^\d{4}-\d{2}-\d{2}$/.test(query.to) ? DateTime.fromISO(query.to, { zone }).endOf('day').toJSDate() : clubDate(query.to) : undefined;
    if (from && to && from > to) throw new BadRequestException('Начало периода позже окончания');
    const where: Prisma.VetRecordWhereInput = { horseId: query.horseId, type: query.type, performedAt: {
      ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}),
    } };
    const now = new Date();
    const today = clubDay(now);
    if (query.due === 'overdue' || query.due === 'soon') {
      where.calendarEvent = { followup: { status: { not: 'completed' }, eventDate: query.due === 'overdue'
        ? { lt: today.toJSDate() }
        : { gte: today.toJSDate(), lt: today.plus({ days: 31 }).toJSDate() } } };
    }
    const [data, total] = await this.prisma.$transaction([
      this.prisma.vetRecord.findMany({ where, include, orderBy: [{ performedAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }], skip: query.offset ?? 0, take: query.limit ?? 20 }),
      this.prisma.vetRecord.count({ where }),
    ]);
    return { data: data.map(r => recordReminder(r, now)), total };
  }
  private data(dto: CreateVetRecordDto | UpdateVetRecordDto, current?: { type: VetRecordType; performedAt: Date; nextDueDate: Date | null }) {
    const performedAt = dto.performedAt ? clubDate(dto.performedAt) : current!.performedAt;
    const type = dto.type ?? current!.type;
    if (performedAt > new Date()) throw new BadRequestException('Выполненная процедура не может быть в будущем');
    const nextDueDate = dto.nextDueDate !== undefined ? dto.nextDueDate === null ? null : clubDate(dto.nextDueDate)
      : !current || dto.type !== undefined || dto.performedAt !== undefined ? nextVetDate(type, performedAt) : current.nextDueDate;
    if (nextDueDate && nextDueDate <= performedAt) throw new BadRequestException('Следующая процедура должна быть позже выполненной');
    return { ...dto, type, performedAt, nextDueDate };
  }
  private async lockHorses(tx: Prisma.TransactionClient, ids: string[]) {
    for (const id of [...new Set(ids)].sort()) {
      await tx.$queryRaw`SELECT "id" FROM "Horse" WHERE "id"=${id}::uuid FOR UPDATE`;
      if (!await tx.horse.findUnique({ where: { id }, select: { id: true } })) throw new NotFoundException('Лошадь не найдена');
    }
  }
  create(dto: CreateVetRecordDto, author: string) {
    return serializable(this.prisma, async tx => {
      await this.lockHorses(tx, [dto.horseId]);
      const data = this.data(dto);
      await applyCastration(tx, dto.horseId, data.type);
      return tx.vetRecord.create({ data: { ...data, title: dto.title, specialist: dto.specialist, horseId: dto.horseId, createdById: author }, include });
    });
  }
  batch(dto: BatchVetRecordDto, author: string) {
    if (!['VACCINATION', 'DEWORMING'].includes(dto.type)) throw new BadRequestException('Массовая запись доступна для вакцинации и дегельминтизации');
    const { horseIds, horseId: _unused, ...details } = dto;
    return serializable(this.prisma, async tx => {
      await this.lockHorses(tx, horseIds);
      const records = [];
      for (const horseId of horseIds) records.push(await tx.vetRecord.create({ data: { ...this.data({ ...details, horseId }), title: details.title, specialist: details.specialist, horseId, createdById: author }, include }));
      return { data: records, total: records.length };
    });
  }
  update(id: string, dto: UpdateVetRecordDto) {
    if (Object.values(dto).some(value => value === null) && ['horseId', 'type', 'title', 'performedAt', 'specialist'].some(key => (dto as Record<string, unknown>)[key] === null)) throw new BadRequestException('Обязательные поля нельзя очищать');
    return serializable(this.prisma, async tx => {
      const current = await tx.vetRecord.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Ветзапись не найдена');
      await this.lockHorses(tx, [current.horseId, dto.horseId ?? current.horseId]);
      const data = this.data(dto, current);
      await applyCastration(tx, dto.horseId ?? current.horseId, data.type);
      return tx.vetRecord.update({ where: { id }, data, include });
    });
  }
  async remove(id: string) {
    try {
      return await serializable(this.prisma, async tx => {
        const record = await tx.vetRecord.findUnique({ where: { id } });
        if (!record) throw new NotFoundException('Ветзапись не найдена');
        await this.lockHorses(tx, [record.horseId]);
        return tx.vetRecord.delete({ where: { id } });
      });
    }
    catch (error) { if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') throw new NotFoundException('Ветзапись не найдена'); throw error; }
  }
  health(id: string, dto: HorseHealthDto) {
    const quarantineUntil = dto.quarantineUntil ? /^\d{4}-\d{2}-\d{2}$/.test(dto.quarantineUntil)
      ? DateTime.fromISO(dto.quarantineUntil, { zone }).endOf('day').toJSDate() : clubDate(dto.quarantineUntil) : null;
    if (dto.quarantineUntil && dto.healthStatus !== 'QUARANTINE') throw new BadRequestException('Срок карантина доступен только для карантина');
    if (quarantineUntil && quarantineUntil < new Date()) throw new BadRequestException('Срок карантина не может быть в прошлом');
    return serializable(this.prisma, async tx => {
      await this.lockHorses(tx, [id]);
      const status = { HEALTHY: 'active', TREATMENT: 'sick', QUARANTINE: 'quarantine', RETIRED: 'rest' } as const;
      return tx.horse.update({ where: { id }, data: { healthStatus: dto.healthStatus, quarantineUntil: dto.healthStatus === 'QUARANTINE' ? quarantineUntil : null,
        status: status[dto.healthStatus], isUnavailable: dto.healthStatus !== 'HEALTHY' } });
    });
  }
  async summary(now = new Date(), horseId?: string) {
    const today = clubDay(now);
    const horizon = today.plus({ days: 31 }).toJSDate();
    const pending = { status: { not: 'completed' }, eventDate: { lt: horizon } } satisfies Prisma.VetEventWhereInput;
    const [records, restrictedHorses, events] = await this.prisma.$transaction([
      this.prisma.vetRecord.findMany({ where: { horseId, horse: { deletedAt: null }, calendarEvent: { followup: pending } },
        orderBy: [{ nextDueDate: 'asc' }, { id: 'asc' }], include }),
      this.prisma.horse.findMany({ where: { id: horseId, deletedAt: null, healthStatus: { in: ['TREATMENT', 'QUARANTINE', 'RETIRED'] } },
        ...horse, orderBy: { name: 'asc' } }),
      this.prisma.vetEvent.findMany({ where: { ...pending, horseId, horse: { deletedAt: null } },
        select: { id: true, horseId: true, horse, eventDate: true, type: true, status: true,
          predecessor: { select: { sourceVetRecord: { select: { title: true } }, sourceHealthLogId: true } } },
        orderBy: [{ eventDate: 'asc' }, { id: 'asc' }] }),
    ]);
    const buckets = <T>(entries: T[], date: (entry: T) => Date) => {
      const between = (start: DateTime, end: DateTime) => entries.filter(entry => date(entry) >= start.toJSDate() && date(entry) < end.toJSDate());
      return { overdue: entries.filter(entry => date(entry) < today.toJSDate()),
        next14Days: between(today, today.plus({ days: 15 })), next30Days: between(today, today.plus({ days: 31 })),
        thisMonth: between(today.startOf('month'), today.plus({ months: 1 }).startOf('month')) };
    };
    const reminders = events.map(({ predecessor, ...event }) => ({ ...event, status: vetStatus(event, now),
      title: predecessor?.sourceVetRecord?.title,
      source: predecessor?.sourceVetRecord ? 'record' : predecessor?.sourceHealthLogId ? 'healthLog' : 'calendar' }));
    return { ...buckets(records.map(record => recordReminder(record, now)), record => record.nextDueDate!),
      reminders: buckets(reminders, event => event.eventDate), restrictedHorses, timeZone: zone };
  }
  async passport(id: string) {
    const horse = await this.prisma.horse.findUnique({ where: { id }, include: {
      vetRecords: { include, orderBy: [{ performedAt: 'desc' }, { id: 'desc' }] },
      vetEvents: { orderBy: [{ eventDate: 'desc' }, { id: 'desc' }] }, healthLogs: { orderBy: { occurredAt: 'desc' } },
    } });
    if (!horse) throw new NotFoundException('Лошадь не найдена');
    const generatedAt = new Date();
    return { horse: { ...horse, vetRecords: horse.vetRecords.map(record => recordReminder(record, generatedAt)),
      vetEvents: horse.vetEvents.map(event => ({ ...event, status: vetStatus(event, generatedAt) })) }, generatedAt, timeZone: zone };
  }
}
