import type { VetRecordType } from '@prisma/client';
import { DateTime } from 'luxon';

export const VET_ZONE = 'Europe/Moscow';
export const VET_INTERVALS: Partial<Record<VetRecordType, number>> = {
  DEWORMING: 90, FARRIER: 45, BLOOD_TEST: 180, VACCINATION: 365, DENTAL: 365,
};
export const clubDate = (value: string) => DateTime.fromISO(value, { zone: VET_ZONE }).toJSDate();
export const clubDay = (value: Date) => DateTime.fromJSDate(value, { zone: VET_ZONE }).startOf('day');

export function nextVetDate(type: VetRecordType, date: Date) {
  const days = VET_INTERVALS[type];
  return days ? DateTime.fromJSDate(date, { zone: VET_ZONE }).plus({ days }).toJSDate() : null;
}

export function vetDueStatus(date: Date | null, now = new Date()) {
  if (!date) return 'none';
  const today = clubDay(now);
  const due = clubDay(date);
  return due < today ? 'overdue' : due <= today.plus({ days: 30 }) ? 'soon' : 'current';
}

export function vetStatus(event: { status: string; eventDate: Date }, now: Date) {
  return event.status === 'completed' ? 'completed' : clubDay(event.eventDate) < clubDay(now) ? 'overdue' : 'scheduled';
}
