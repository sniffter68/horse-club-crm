import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type VetRecord } from '@prisma/client';
import { DateTime } from 'luxon';
import { PrismaService } from '../prisma/prisma.service';
import { serializable } from './boarding.service';
import { applyCastration } from './vet-horse-sex';
import { clubDate, clubDay, nextVetDate, vetDueStatus, vetStatus, VET_ZONE as zone } from './vet-dates';
import { BatchVetRecordDto, CreateVetRecordDto, HorseHealthDto, UpdateVetRecordDto, VetRecordQueryDto } from './vet-record.dto';
import { applyProcedureQuarantine, catalogRecordType, procedureNextDate, procedureWorkPause, resolveVetProcedure } from './vet-procedure';
import type { VetTemplateDto } from './vet-template.dto';

export { nextVetDate, vetDueStatus, VET_INTERVALS } from './vet-dates';
const horse = { select: { id: true, name: true, healthStatus: true, quarantineUntil: true } } satisfies Prisma.HorseDefaultArgs;
const include = { horse, createdBy: { select: { id: true, email: true } },
  procedure: { select: { id: true, code: true, name: true } },
  catalogMedication: { select: { id: true, name: true, dopingStatus: true } },
  catalogSpecialist: { select: { id: true, name: true, role: true, phone: true, contactNote: true } },
  calendarEvent: { select: { followup: { select: { id: true, eventDate: true, reminderAt: true, status: true } } } },
} satisfies Prisma.VetRecordInclude;

function recordFields<T extends VetRecord>(record: T) {
  return { ...record, nextDueDate: record.nextDueAt, specialist: record.vetName ?? '' };
}

function recordReminder(record: Prisma.VetRecordGetPayload<{ include: typeof include }>, now: Date) {
  const { calendarEvent, ...entry } = record;
  const followup = calendarEvent?.followup;
  let dueStatus: 'completed' | 'superseded' | 'manual' | ReturnType<typeof vetDueStatus> = 'none';
  if (followup?.status === 'completed') dueStatus = 'completed';
  else if (followup) {
    dueStatus = vetDueStatus(followup.eventDate, now);
    if (dueStatus !== 'overdue' && (followup.reminderAt || entry.templateId)) {
      dueStatus = followup.reminderAt && followup.reminderAt <= now ? 'soon' : 'current';
    }
  } else if (entry.nextDueAt) dueStatus = entry.autoSchedule ? 'superseded' : 'manual';
  return { ...recordFields(entry), followupId: followup?.id, reminderAt: followup?.reminderAt, dueStatus };
}

@Injectable()
export class VetRecordService {
  constructor(private readonly prisma: PrismaService) {}
  async templates() {
    const data = await this.prisma.vetProcedureTemplate.findMany({ orderBy: [{ archived: 'asc' }, { title: 'asc' }, { id: 'asc' }] });
    return { data, total: data.length };
  }
  saveTemplate(dto: VetTemplateDto, id?: string) {
    if (!id) return this.prisma.vetProcedureTemplate.create({ data: dto });
    return this.prisma.vetProcedureTemplate.update({ where: { id }, data: dto }).catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new NotFoundException('Шаблон процедуры не найден');
      }
      throw error;
    });
  }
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
      where.calendarEvent = { followup: { status: { not: 'completed' }, ...(query.due === 'overdue'
        ? { eventDate: { lt: today.toJSDate() } }
        : { eventDate: { gte: today.toJSDate() }, OR: [
          { reminderAt: { lte: now } },
          { templateId: null, reminderAt: null, eventDate: { lt: today.plus({ days: 31 }).toJSDate() } },
        ] }) } };
    }
    const [data, total] = await this.prisma.$transaction([
      this.prisma.vetRecord.findMany({ where, include, orderBy: [{ performedAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }], skip: query.offset ?? 0, take: query.limit ?? 20 }),
      this.prisma.vetRecord.count({ where }),
    ]);
    return { data: data.map(r => recordReminder(r, now)), total };
  }
  async find(id: string) {
    const record = await this.prisma.vetRecord.findUnique({ where: { id }, include });
    if (!record) throw new NotFoundException('Ветзапись не найдена');
    return recordReminder(record, new Date());
  }
  private async data(tx: Prisma.TransactionClient, dto: CreateVetRecordDto | UpdateVetRecordDto, current?: VetRecord) {
    const { specialist, specialistId, vetName, nextDueDate, nextDueAt, batchExpiresAt, workPauseUntil, ...fields } = dto;
    const { settings, template, changedTemplate } = await resolveVetProcedure(tx, dto, current);
    const procedureId = dto.procedureId === undefined ? current?.procedureId : dto.procedureId;
    const changedProcedure = Boolean(procedureId && procedureId !== current?.procedureId);
    const procedure = procedureId ? await tx.vetProcedure.findUnique({ where: { id: procedureId } }) : null;
    if (changedProcedure && !procedure?.isActive) throw new NotFoundException('Активная процедура не найдена');
    if (dto.medicationId && dto.medicationId !== current?.medicationId) {
      const medication = await tx.vetMedication.findUnique({ where: { id: dto.medicationId } });
      if (!medication?.isActive) throw new NotFoundException('Активный препарат не найден');
    }
    let selectedName: string | undefined;
    if (specialistId && specialistId !== current?.specialistId) {
      const selected = await tx.vetSpecialist.findUnique({ where: { id: specialistId }, select: { name: true, isActive: true } });
      if (!selected?.isActive) throw new NotFoundException('Активный специалист не найден');
      selectedName = selected.name;
    }
    const performedAt = dto.performedAt ? clubDate(dto.performedAt) : current?.performedAt;
    const type = dto.type ?? template?.type ?? (changedProcedure && procedure ? catalogRecordType(procedure.code) : current?.type);
    const title = dto.title ?? template?.title ?? (changedProcedure ? procedure?.name : current?.title);
    if (!type || !title || !performedAt) throw new BadRequestException('Укажите тип, название и дату процедуры');
    if (performedAt > new Date()) throw new BadRequestException('Выполненная процедура не может быть в будущем');
    const recalculate = !current || changedTemplate || changedProcedure || dto.intervalDays !== undefined
      || type !== current.type || performedAt.getTime() !== current.performedAt.getTime();
    const legacy = settings.templateId || dto.intervalDays === null ? null : nextVetDate(type, performedAt);
    const nextDue = procedureNextDate(performedAt, nextDueAt === undefined ? nextDueDate : nextDueAt,
      recalculate ? settings.intervalDays : null, recalculate ? legacy : current.nextDueAt);
    const pause = workPauseUntil !== undefined ? workPauseUntil === null ? null : clubDate(workPauseUntil)
      : procedure?.workPauseDays != null ? procedureWorkPause(performedAt, procedure.workPauseDays)
      : current?.workPauseUntil;
    if (pause && pause < performedAt) throw new BadRequestException('Пауза не может закончиться до проведения процедуры');
    return { ...fields, ...settings, type, title, performedAt, nextDueAt: nextDue,
      specialistId,
      vetName: vetName === undefined ? specialist ?? selectedName ?? current?.vetName ?? null
        : vetName ?? selectedName ?? (specialistId ? current?.vetName ?? null : null),
      batchExpiresAt: batchExpiresAt ? clubDate(batchExpiresAt) : batchExpiresAt,
      workPauseUntil: pause };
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
      const data = await this.data(tx, dto);
      await applyCastration(tx, dto.horseId, data.type);
      await applyProcedureQuarantine(tx, dto.horseId, data.performedAt, data.quarantineDays);
      return recordFields(await tx.vetRecord.create({ data: { ...data, horseId: dto.horseId, createdById: author }, include }));
    });
  }
  batch(dto: BatchVetRecordDto, author: string) {
    const validateType = (type: string) => {
      if (!['VACCINATION', 'DEWORMING'].includes(type)) throw new BadRequestException('Массовая запись доступна для вакцинации и дегельминтизации');
    };
    if (dto.type) validateType(dto.type);
    const { horseIds, horseId: _unused, ...details } = dto;
    return serializable(this.prisma, async tx => {
      await this.lockHorses(tx, horseIds);
      const records = [];
      const data = await this.data(tx, details);
      validateType(data.type);
      for (const horseId of horseIds) {
        await applyProcedureQuarantine(tx, horseId, data.performedAt, data.quarantineDays);
        records.push(recordFields(await tx.vetRecord.create({ data: { ...data, horseId, createdById: author }, include })));
      }
      return { data: records, total: records.length };
    });
  }
  update(id: string, dto: UpdateVetRecordDto) {
    if (Object.values(dto).some(value => value === null) && ['horseId', 'type', 'title', 'performedAt', 'specialist'].some(key => (dto as Record<string, unknown>)[key] === null)) throw new BadRequestException('Обязательные поля нельзя очищать');
    if (dto.passportEntry === null) throw new BadRequestException('Укажите, внесена ли запись в паспорт');
    return serializable(this.prisma, async tx => {
      const current = await tx.vetRecord.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Ветзапись не найдена');
      await this.lockHorses(tx, [current.horseId, dto.horseId ?? current.horseId]);
      const data = await this.data(tx, dto, current);
      const horseId = dto.horseId ?? current.horseId;
      await applyCastration(tx, horseId, data.type);
      if (horseId !== current.horseId || data.performedAt.getTime() !== current.performedAt.getTime()
        || data.quarantineDays !== current.quarantineDays) {
        await applyProcedureQuarantine(tx, horseId, data.performedAt, data.quarantineDays);
      }
      return recordFields(await tx.vetRecord.update({ where: { id }, data, include }));
    });
  }
  async remove(id: string) {
    try {
      return await serializable(this.prisma, async tx => {
        const record = await tx.vetRecord.findUnique({ where: { id } });
        if (!record) throw new NotFoundException('Ветзапись не найдена');
        await this.lockHorses(tx, [record.horseId]);
        return recordFields(await tx.vetRecord.delete({ where: { id } }));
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
        orderBy: [{ nextDueAt: 'asc' }, { id: 'asc' }], include }),
      this.prisma.horse.findMany({ where: { id: horseId, deletedAt: null, healthStatus: { in: ['TREATMENT', 'QUARANTINE', 'RETIRED'] } },
        ...horse, orderBy: { name: 'asc' } }),
      this.prisma.vetEvent.findMany({ where: { ...pending, horseId, horse: { deletedAt: null } },
        select: { id: true, horseId: true, horse, eventDate: true, type: true, status: true, procedureTitle: true,
          predecessor: { select: { sourceVetRecord: { select: { title: true } }, sourceHealthLogId: true } } },
        orderBy: [{ eventDate: 'asc' }, { id: 'asc' }] }),
    ]);
    const buckets = <T>(entries: T[], date: (entry: T) => Date) => {
      const between = (start: DateTime, end: DateTime) => entries.filter(entry => date(entry) >= start.toJSDate() && date(entry) < end.toJSDate());
      return { overdue: entries.filter(entry => date(entry) < today.toJSDate()),
        next14Days: between(today, today.plus({ days: 15 })), next30Days: between(today, today.plus({ days: 31 })),
        thisMonth: between(today.startOf('month'), today.plus({ months: 1 }).startOf('month')) };
    };
    const reminders = events.map(({ predecessor, procedureTitle, ...event }) => ({ ...event, status: vetStatus(event, now),
      title: predecessor?.sourceVetRecord?.title ?? procedureTitle,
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
