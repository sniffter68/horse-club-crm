import { DateTime } from 'luxon'
import type { Trainer } from '../catalogs/types'
import { clubHoursForDate } from './clubHours'
import { CLUB_TIME_ZONE } from './time'
import type { ScheduleEntry } from './triad'
import type { ClubSchedule } from './types'

export type ScheduleMode = 'day' | 'trainers' | 'week'
export type TrainerWindow = { trainerId: string; trainerName: string; start: number; end: number }

export const dayClock = (at: number) => DateTime.fromMillis(at, { zone: CLUB_TIME_ZONE }).toFormat('HH:mm')
export const trainerInitials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(word => word[0]?.toUpperCase()).join('')
export const shortTrainerName = (name: string) => {
  const [first, ...rest] = name.trim().split(/\s+/)
  return rest.length ? first[0] + '. ' + rest.join(' ') : first
}
export function scheduleWeek(date: string) {
  const start = DateTime.fromISO(date, { zone: CLUB_TIME_ZONE }).startOf('week')
  return Array.from({ length: 7 }, (_, index) => start.plus({ days: index }))
}
export function entriesForDay(entries: ScheduleEntry[], date: string) {
  const start = DateTime.fromISO(date, { zone: CLUB_TIME_ZONE }).startOf('day')
  const end = start.plus({ days: 1 })
  return entries.filter(entry => +new Date(entry.startTime) < +end && +new Date(entry.endTime) > +start)
}
export function paymentTone(summary?: string) {
  if (!summary) return undefined
  if (summary === 'Оплачено' || summary === 'По абонементу') return 'paid'
  if (summary === 'Не оплачено') return 'unpaid'
  return 'partial'
}
export function paymentCaption(summary?: string) {
  return paymentTone(summary) === 'partial' ? 'Предоплата' : summary
}
export function daySummary(entries: ScheduleEntry[]) {
  const result = { total: entries.length, paid: 0, unpaid: 0, partial: 0, unknown: 0 }
  for (const entry of entries) {
    const tone = paymentTone(entry.paymentSummary)
    if (tone) result[tone]++
    else result.unknown++
  }
  return result
}
// Conservative trainer-only hints: an entirely unoccupied 60-minute interval.
// A free trainer does NOT imply a horse, arena, or rider is available.
export function trainerWindows(schedule: ClubSchedule, date: string, trainers: Trainer[], fullEntries: ScheduleEntry[], now: number): TrainerWindow[] {
  const hours = clubHoursForDate(schedule, date)
  if (!hours.isWorkingDay) return []
  const start = +DateTime.fromISO(date + 'T' + hours.openTime, { zone: CLUB_TIME_ZONE })
  const end = +DateTime.fromISO(date + 'T' + hours.closeTime, { zone: CLUB_TIME_ZONE })
  const step = 15 * 60_000, length = 60 * 60_000
  const earliest = start + Math.max(0, Math.ceil((now - start) / step)) * step
  return trainers.filter(trainer => trainer.isActive !== false).flatMap(trainer => {
    const busy = fullEntries.filter(entry => entry.active && entry.trainerId === trainer.id)
    for (let at = earliest; at + length <= end; at += step) {
      if (!busy.some(entry => +new Date(entry.startTime) < at + length && +new Date(entry.endTime) > at))
        return [{ trainerId: trainer.id, trainerName: trainer.fullName || trainer.name, start: at, end: at + length }]
    }
    return []
  }).sort((a, b) => a.start - b.start || a.trainerName.localeCompare(b.trainerName, 'ru'))
}

export const windowStart = (window: TrainerWindow) => DateTime.fromMillis(window.start, { zone: CLUB_TIME_ZONE }).toFormat("yyyy-MM-dd'T'HH:mm")
