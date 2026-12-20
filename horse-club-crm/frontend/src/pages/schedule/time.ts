import { DateTime } from 'luxon'

export const CLUB_TIME_ZONE = import.meta.env.VITE_CLUB_TIME_ZONE || 'Europe/Moscow'
export function toLocalInput(date: Date): string {
  return DateTime.fromJSDate(date, { zone: CLUB_TIME_ZONE }).toFormat("yyyy-MM-dd'T'HH:mm")
}
export function toInstant(value: string): string {
  const date = DateTime.fromISO(value, { zone: CLUB_TIME_ZONE })
  if (!date.isValid || date.toFormat("yyyy-MM-dd'T'HH:mm") !== value || date.getPossibleOffsets().length !== 1) {
    throw new Error('Укажите однозначное время начала в часовом поясе клуба')
  }
  return date.toUTC().toISO()!
}
export function formatTime(value: string): string {
  return DateTime.fromISO(value, { zone: CLUB_TIME_ZONE }).setLocale('ru').toFormat('dd LLL yyyy, HH:mm')
}

export function formatLessonInterval(startTime: string, endTime: string): string {
  const start = DateTime.fromISO(startTime, { zone: CLUB_TIME_ZONE }).setLocale('ru')
  const end = DateTime.fromISO(endTime, { zone: CLUB_TIME_ZONE }).setLocale('ru')
  return `${start.toFormat('d LLL yyyy, HH:mm')}–${end.toFormat(start.hasSame(end, 'day') ? 'HH:mm' : 'd LLL yyyy, HH:mm')}`
}
