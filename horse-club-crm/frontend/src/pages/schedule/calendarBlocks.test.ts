import { describe, expect, it } from 'vitest'
import { calendarBlocks, lessonCount } from './calendarBlocks'
import type { ScheduleEntry } from './triad'
const entry = (id: string, start: number, end: number, source: ScheduleEntry['source'] = 'lesson') =>
  ({ id, source, startTime: new Date(start * 60_000).toISOString(), endTime: new Date(end * 60_000).toISOString() } as ScheduleEntry)

describe('calendar display blocks', () => {
  it('groups crossed and simultaneous intervals without altering their timestamps', () => {
    const rows = [entry('a', 0, 30), entry('b', 15, 60), entry('c', 30, 45, 'booking'), entry('d', 60, 90)]
    const grouped = calendarBlocks(rows, true)
    expect(grouped.map(block => block.entries.map(row => row.id))).toEqual([['a','b','c'],['d']])
    expect(grouped[0]).toMatchObject({ start: rows[0].startTime, end: rows[1].endTime })
    expect(grouped[0].entries).toEqual(rows.slice(0,3))
    expect(calendarBlocks([...rows].reverse(), true)).toEqual(grouped)
    expect(calendarBlocks(rows, false).map(block=>block.entries[0])).toEqual(rows)
  })
  it('restores independent adjacent blocks and preserves lesson/booking identity', () => {
    const rows = [entry('same', 0, 15), entry('same', 0, 15, 'booking'), entry('next', 15, 30)]
    const blocks = calendarBlocks(rows, true)
    expect(blocks).toHaveLength(2)
    expect(blocks[0].entries).toHaveLength(2)
    expect(blocks[0].id).toContain('triad:same')
    expect(blocks[1].id).toBe('next')
  })
  it('formats the plural correctly', () => {
    expect([1,2,5,11,21,24].map(n=>lessonCount(n))).toEqual(['1 занятие','2 занятия','5 занятий','11 занятий','21 занятие','24 занятия'])
  })
})
