import type { ScheduleEntry } from './triad'

export type ScheduleDensity = 'compact' | 'detailed'
export const calendarEntryId = (entry: ScheduleEntry) => entry.source === 'booking' ? `triad:${entry.id}` : entry.id
export type CalendarBlock = { id: string; start: string; end: string; entries: ScheduleEntry[] }

// Connected overlaps become one calendar display block, never a new business record.
// Touching intervals remain independent; every entry retains its original times and identity.
export function calendarBlocks(entries: ScheduleEntry[], groupOverlaps: boolean): CalendarBlock[] {
  const sorted = [...entries].sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime) || calendarEntryId(a).localeCompare(calendarEntryId(b)))
  const blocks: CalendarBlock[] = []
  for (const entry of sorted) {
    const current = blocks.at(-1)
    if (groupOverlaps && current && Date.parse(entry.startTime) < Date.parse(current.end)) {
      current.entries.push(entry)
      if (Date.parse(entry.endTime) > Date.parse(current.end)) current.end = entry.endTime
    } else blocks.push({ id: calendarEntryId(entry), start: entry.startTime, end: entry.endTime, entries: [entry] })
  }
  return blocks.map(block => block.entries.length > 1
    ? { ...block, id: `overlap:${block.entries.map(calendarEntryId).join('|')}` } : block)
}

export function lessonCount(count: number, short = false) {
  const mod = count % 100, last = count % 10
  return `${count} ${short ? 'зан.' : mod >= 11 && mod <= 14 ? 'занятий' : last === 1 ? 'занятие' : last >= 2 && last <= 4 ? 'занятия' : 'занятий'}`
}
