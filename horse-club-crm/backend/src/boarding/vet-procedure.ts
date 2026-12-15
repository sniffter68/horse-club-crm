import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Prisma, VetEventType, VetRecordType } from '@prisma/client';
import { DateTime } from 'luxon';
import { clubDate, clubDay, VET_ZONE } from './vet-dates';
import type { VetProcedureDto } from './vet-template.dto';

type Settings = Required<VetProcedureDto>;

const eventTypes = {
  VACCINATION: 'vaccination', DEWORMING: 'deworming', FARRIER: 'shoeing', EXAMINATION: 'vet_check', DENTAL: 'dentist',
  CASTRATION: 'CASTRATION', TEETH_FLOATING: 'TEETH_FLOATING', BLOOD_TEST: 'BLOOD_TEST', TREATMENT: 'TREATMENT',
} as const satisfies Record<VetRecordType, VetEventType>;

export function catalogRecordType(code: string): VetRecordType {
  switch (code) {
    case 'SUR-CAS': return 'CASTRATION';
    case 'PRE-DEW': return 'DEWORMING';
    case 'PRE-HOOF':
    case 'PRE-SHOE': return 'FARRIER';
    case 'PRE-DENT':
    case 'SUR-DENT': return 'DENTAL';
  }
  const prefix = code.split('-', 1)[0];
  if (prefix === 'VAC') return 'VACCINATION';
  if (['TX', 'SUR', 'REH', 'EMR'].includes(prefix)) return 'TREATMENT';
  return 'EXAMINATION';
}

export function vetEventType(type: VetRecordType): VetEventType {
  return eventTypes[type];
}

export function vetRecordType(type: VetEventType): VetRecordType {
  switch (type) {
    case 'vaccination': return 'VACCINATION';
    case 'deworming': return 'DEWORMING';
    case 'shoeing': return 'FARRIER';
    case 'vet_check': return 'EXAMINATION';
    case 'dentist': return 'DENTAL';
    default: return type;
  }
}

export async function resolveVetProcedure(tx: Prisma.TransactionClient, dto: VetProcedureDto, current?: Settings) {
  const changedTemplate = dto.templateId !== undefined && dto.templateId !== current?.templateId;
  const template = changedTemplate && dto.templateId
    ? await tx.vetProcedureTemplate.findUnique({ where: { id: dto.templateId } }) : null;
  if (changedTemplate && dto.templateId && (!template || template.archived)) {
    throw new NotFoundException('Активный шаблон процедуры не найден');
  }
  const defaults = changedTemplate ? template : current;
  const settings: Settings = {
    templateId: dto.templateId !== undefined ? dto.templateId : current?.templateId ?? null,
    intervalDays: dto.intervalDays !== undefined ? dto.intervalDays : defaults?.intervalDays ?? null,
    reminderDays: dto.reminderDays !== undefined ? dto.reminderDays : defaults?.reminderDays ?? null,
    autoSchedule: dto.autoSchedule ?? defaults?.autoSchedule ?? true,
    quarantineDays: dto.quarantineDays !== undefined ? dto.quarantineDays : defaults?.quarantineDays ?? null,
  };
  return { settings, template, changedTemplate };
}

export function procedureNextDate(date: Date, explicit: string | null | undefined, interval: number | null, fallback: Date | null) {
  const next = explicit === undefined
    ? interval === null ? fallback : DateTime.fromJSDate(date, { zone: VET_ZONE }).plus({ days: interval }).toJSDate()
    : explicit === null ? null : clubDate(explicit);
  if (next && next <= date) throw new BadRequestException('Следующая процедура должна быть позже выполненной');
  return next;
}

export function procedureReminderAt(date: Date, days: number | null) {
  return days === null ? null : clubDay(date).minus({ days }).toJSDate();
}

export function procedureWorkPause(date: Date, days: number) {
  return DateTime.fromJSDate(date, { zone: VET_ZONE }).plus({ days }).toJSDate();
}

export async function applyProcedureQuarantine(tx: Prisma.TransactionClient, horseId: string, date: Date, days: number | null, now = new Date()) {
  if (days === null) return;
  const until = DateTime.fromJSDate(date, { zone: VET_ZONE }).plus({ days }).toJSDate();
  if (until <= now) return;
  await tx.horse.updateMany({
    where: { id: horseId, deletedAt: null, OR: [
      { healthStatus: 'HEALTHY', status: 'active', isUnavailable: false },
      { healthStatus: 'QUARANTINE', quarantineUntil: { lt: until } },
    ] },
    data: { healthStatus: 'QUARANTINE', status: 'quarantine', isUnavailable: true, quarantineUntil: until },
  });
}
