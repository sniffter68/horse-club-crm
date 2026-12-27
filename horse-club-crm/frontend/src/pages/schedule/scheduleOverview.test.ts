import { describe, expect, it } from 'vitest'
import type { Trainer } from '../catalogs/types'
import type { ScheduleEntry } from './triad'
import type { ClubSchedule } from './types'
import { dayClock, daySummary, entriesForDay, scheduleWeek, trainerWindows } from './scheduleOverview'

const date = '2026-12-27'
const schedule: ClubSchedule = { openTime: '09:00', closeTime: '18:00', daysOfWeekOff: [] }
const trainer = (id: string, isActive = true): Trainer => ({ id, name: id, isActive, maxDailyLoad: 360, phone: null, qualification: null })
const entry = (id: string, trainerId: string, start: string, end: string, active = true): ScheduleEntry => ({
  id, source: 'lesson', trainerId, trainerName: trainerId, horses: [], riders: [], discipline: 'lesson', status: 'SCHEDULED', active, completed: false,
  startTime: date + 'T' + start + ':00+03:00', endTime: date + 'T' + end + ':00+03:00',
})
const beforeOpen = +new Date(date + 'T08:30:00+03:00')

describe('schedule overview', () => {
  it('uses the Monday-Sunday week in club time', () => {
    expect(scheduleWeek(date).map(day => day.toISODate())).toEqual(['2026-12-21','2026-12-22','2026-12-23','2026-12-24','2026-12-25','2026-12-26','2026-12-27'])
    expect(entriesForDay([entry('a', 't', '09:00', '10:00')], '2026-12-26')).toHaveLength(0)
  })
  it('finds only fully empty one-hour windows even with parallel overlapping bookings', () => {
    const busy = [entry('a', 't', '09:00', '10:00'), entry('b', 't', '09:15', '10:30'), entry('c', 't', '11:00', '12:00')]
    const result = trainerWindows(schedule,date,[trainer('t'),trainer('u'),trainer('inactive',false)],busy,beforeOpen)
    expect(result.map(w => [w.trainerId,dayClock(w.start),dayClock(w.end)])).toEqual([['u','09:00','10:00'],['t','12:00','13:00']])
  })
  it('ignores inactive bookings but excludes any active booking, including completed', () => {
    const busy = [entry('a','t','09:00','10:00',false), { ...entry('b','t','09:30','10:30'), completed:true }]
    expect(trainerWindows(schedule,date,[trainer('t')],busy,beforeOpen).map(w=>dayClock(w.start))).toEqual(['10:30'])
  })
  it('rounds current time up to the next quarter and never suggests after closing', () => {
    expect(trainerWindows(schedule,date,[trainer('t')],[],+new Date(date+'T16:01:00+03:00')).map(w=>dayClock(w.start))).toEqual(['16:15'])
    expect(trainerWindows(schedule,date,[trainer('t')],[],+new Date(date+'T17:01:00+03:00'))).toEqual([])
  })
  it('respects weekly hours and a closed club', () => {
    expect(trainerWindows({...schedule,daysOfWeekOff:[0]},date,[trainer('t')],[],beforeOpen)).toEqual([])
    expect(trainerWindows({...schedule,weekDays:[{dayOfWeek:7, isWorkingDay:true,openTime:'12:00',closeTime:'13:00'}]},date,[trainer('t')],[],beforeOpen).map(w=>dayClock(w.start))).toEqual(['12:00'])
  })
  it('does not present an unknown payment as unpaid', () => {
    const base=entry('a','t','09:00','10:00')
    expect(daySummary([base,{...base,paymentSummary:'Оплачено'},{...base,paymentSummary:'Не оплачено'},{...base,paymentSummary:'Предоплата: 500'}])).toEqual({total:4, paid:1, unpaid:1, partial:1, unknown:1})
  })
})
