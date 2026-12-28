import { clubHoursForDate } from './clubHours'
import { useRef, useState, type ReactNode } from 'react'
import type { ScheduleMove } from './reschedule'
import { parallelLayout } from './parallelLayout'
import type { ScheduleDensity } from './calendarBlocks'
import { Button, Empty, Progress, Tooltip, Popover } from 'antd'
import { DateTime } from 'luxon'
import type { Arena, Horse, Trainer } from '../catalogs/types'
import type { ClubSchedule, DailyHorseWorkload } from './types'
import { CLUB_TIME_ZONE, toInstant } from './time'
import { ScheduleEventContent } from './ScheduleEventContent'
import { eventSummary, eventTime } from './scheduleEventPresentation'
import { dayClock, paymentCaption, paymentTone, trainerInitials, windowStart, type TrainerWindow } from './scheduleOverview'
import { peakOccupancy, type ScheduleEntry, type TriadValues } from './triad'

export type ResourceGrouping = 'calendar' | 'trainers' | 'horses' | 'arenas'
export function ResourceSchedule({ grouping, date, schedule, entries, trainers, horses, arenas, workloads, occupancy, windows = [], density = 'compact', compact = false, allTrainers = trainers, trainerFilter, onTrainerFilter, canManage, onBook, onOpen, renderQuick, onMove, moving }: {
  grouping: Exclude<ResourceGrouping, 'calendar'>; date: string; schedule: ClubSchedule; entries: ScheduleEntry[];
  trainers: Trainer[]; horses: Horse[]; arenas: Arena[]; workloads: DailyHorseWorkload[];
  occupancy?: { arenaId: string; occupied: number; maxRidersCapacity: number }[];
  windows?: TrainerWindow[]; density?: ScheduleDensity; compact?: boolean; allTrainers?: Trainer[]; trainerFilter?: string; onTrainerFilter?: (id: string | undefined) => void;
  renderQuick: (values: Partial<TriadValues>, close: () => void) => ReactNode;
  onMove: (entry: ScheduleEntry, move: ScheduleMove) => void; moving: boolean;
  canManage: boolean; onBook: (values: Partial<TriadValues>) => void; onOpen: (entry: ScheduleEntry) => void;
}) {
  const [quick, setQuick] = useState<string>()
  const [showTimeline, setShowTimeline] = useState(false)
  const drag = useRef<{ entry: ScheduleEntry; offset: number } | null>(null)
  const suppressClick = useRef(false)
  const quickAnchor = useRef<HTMLButtonElement | null>(null)
  const hours = clubHoursForDate(schedule, date)
  const start = +new Date(toInstant(`${date}T${hours.openTime}`)), end = +new Date(toInstant(`${date}T${hours.closeTime}`))
  const scale = grouping === 'trainers' ? density === 'detailed' ? 1.5 : 1 : 3 // compact trainer timeline; detailed horse/arena grid retains its scale.
  const height = (end - start) / 60000 * scale
  const resources = grouping === 'trainers' ? [...trainers.map(t => ({ id: t.id, name: t.fullName || t.name })), ...(!trainerFilter && entries.some(e => !e.trainerId && +new Date(e.startTime) < end && +new Date(e.endTime) > start) ? [{ id: 'unassigned', name: 'Без тренера' }] : [])] : grouping === 'horses' ? [...horses, { id: 'unassigned', name: 'Без лошади' }] : arenas
  const slots = Array.from({ length: Math.ceil((end - start) / 900000) }, (_, i) => start + i * 900000)
  if (!resources.length) return <Empty description="Нет ресурсов для выбранных фильтров" />
  const isDayOff = schedule.daysOfWeekOff.includes(DateTime.fromISO(date, { zone: CLUB_TIME_ZONE }).weekday % 7)
  return <div className={grouping === 'trainers' ? 'schedule-resource-v2' : undefined}>
    {compact && grouping === 'trainers' && <><div className="schedule-mobile-trainer-chips" role="group" aria-label="Тренер расписания">
      <button type="button" aria-pressed={!trainerFilter} onClick={() => onTrainerFilter?.(undefined)}>Все</button>{allTrainers.map(t => <button key={t.id} type="button" aria-pressed={t.id === trainerFilter} onClick={() => onTrainerFilter?.(t.id)}>{(t.fullName || t.name).split(' ')[0]}</button>)}
    </div><div className="schedule-mobile-agenda">{resources.map(resource => {
      const rows = entries.filter(e => (e.trainerId || 'unassigned') === resource.id && +new Date(e.startTime) < end && +new Date(e.endTime) > start).sort((a,b) => +new Date(a.startTime) - +new Date(b.startTime))
      const window = windows.find(w => w.trainerId === resource.id)
      const minutes = rows.reduce((sum,e) => sum + (+new Date(e.endTime) - +new Date(e.startTime)) / 60000, 0)
      const items = [...rows.map(entry => ({ entry, time: +new Date(entry.startTime) })), ...(window ? [{ window, time: window.start }] : [])].sort((a,b) => a.time-b.time)
      return <section className="mobile-agenda-section" key={resource.id}><header><span className="schedule-initials">{trainerInitials(resource.name)}</span><div><strong>{resource.name}</strong><small>{rows.length} зан. · Нагрузка {Number((minutes/60).toFixed(1)).toLocaleString('ru-RU')} ч.</small></div></header>
        {items.length ? items.map(item => 'entry' in item ? <div className="mobile-agenda-row" key={item.entry.id}>
          <div className="mobile-agenda-time"><strong>{eventTime(item.entry).split(' - ')[0]}</strong><small>{eventTime(item.entry).split(' - ')[1]}</small></div>
          <button type="button" className="mobile-agenda-card" aria-label={eventSummary(item.entry)} onClick={() => onOpen(item.entry)}><strong>{item.entry.riders.join(', ') || 'Нет участников'}</strong><small>{[item.entry.horses.map(h => h.name).join(', ') || 'Без лошади', item.entry.arenaName].filter(Boolean).join(' · ')}</small><div><small>{resource.name}</small>{paymentCaption(item.entry.paymentSummary) && <span className={`schedule-tone-${paymentTone(item.entry.paymentSummary)}`}>● {paymentCaption(item.entry.paymentSummary)}</span>}</div></button>
        </div> : <div className="mobile-agenda-row" key={item.window.trainerId + item.time}><div className="mobile-agenda-time"><strong>{dayClock(item.window.start)}</strong><small>{dayClock(item.window.end)}</small></div><button type="button" className="mobile-agenda-window" disabled={!canManage || moving} onClick={() => onBook({trainerId: item.window.trainerId,startTime: windowStart(item.window)})}><strong>＋ Окно тренера · 60 мин</strong><small>Выбрать лошадь и манеж</small></button></div>) : <p className="schedule-secondary">Нет занятий и доступных окон</p>}
      </section>
    })}</div><Button className="schedule-mobile-timeline-toggle" aria-expanded={showTimeline} onClick={() => setShowTimeline(value => !value)}>{showTimeline ? 'Скрыть шкалу времени' : 'Все интервалы'}</Button></>}
    <div hidden={compact && grouping === 'trainers' && !showTimeline}>
    <div className="resource-legend"><span>День: {date.split('-').reverse().join('.')}</span>{grouping === 'horses' && <span className="resource-rest-key">Штриховка — обязательный отдых лошади</span>}{isDayOff && <span>Выходной день клуба</span>}</div>
    <div className="resource-board" role="region" aria-label="Расписание по ресурсам" tabIndex={0}>
      <div className="resource-board-inner">
        <div className="resource-ruler"><div className="resource-header">{grouping === 'trainers' ? 'МСК' : 'Время'}</div><div style={{ height }}>{slots.filter(at => grouping !== 'trainers' || DateTime.fromMillis(at, { zone: CLUB_TIME_ZONE }).minute === 0).map(at => <div key={at} className="resource-tick" style={{ top: (at - start) / 60000 * scale }}>{DateTime.fromMillis(at, { zone: CLUB_TIME_ZONE }).toFormat('HH:mm')}</div>)}</div></div>
        {resources.map(resource => {
          const rows = entries.filter(e => +new Date(e.startTime) < end && +new Date(e.endTime) > start
            && (grouping === 'trainers' ? (e.trainerId || 'unassigned') === resource.id : grouping === 'horses' ? resource.id === 'unassigned' ? !e.horses.length : e.horses.some(h => h.id === resource.id) : e.arenaId === resource.id))
            .sort((a, b) => +new Date(a.startTime) - +new Date(b.startTime) || a.id.localeCompare(b.id))
          const placed = parallelLayout(rows)
          const workload = workloads.find(w => w.horseId === resource.id)
          const arena = arenas.find(a => a.id === resource.id)
          const trainer = trainers.find(t => t.id === resource.id)
          const rests = grouping === 'horses' ? entries.filter(e => e.active && e.horses.some(h => h.id === resource.id)).flatMap(e => {
            const rest = e.horses.find(h => h.id === resource.id)!.restMinutes
            const from = +new Date(e.endTime), to = from + rest * 60000
            return rest > 0 && from < end && to > start ? [{ from, to, rest, id: e.id }] : []
          }) : []
          const window = grouping === 'trainers' ? windows.find(w => w.trainerId === resource.id) : undefined
          const minutes = rows.reduce((sum,e) => sum + (+new Date(e.endTime) - +new Date(e.startTime)) / 60000, 0)
          const minCardWidth = grouping === 'trainers' ? 220 : 132
          const parallelWidth = Math.max(0, ...placed.map(row => row.lanes)) * minCardWidth
          return <section key={resource.id} className={`resource-column resource-column--${grouping}`} style={parallelWidth > 260 ? { minWidth: parallelWidth } : undefined} aria-label={resource.name}>
            <header className="resource-header">{grouping === 'trainers' ? <div className="resource-trainer-head"><span className="schedule-initials">{trainerInitials(resource.name)}</span><div><strong>{resource.name}</strong><small>{rows.length} зан. · {Number((minutes/60).toFixed(1)).toLocaleString('ru-RU')} ч.</small><span className="resource-capacity" title="Пик числа одновременных всадников">{peakOccupancy(rows, start, end)} / {trainer?.maxParallelLessons ?? 4} всадников</span></div></div> : <strong>{resource.name}</strong>}
              {grouping === 'horses' && resource.id !== 'unassigned' && (workload ? <><span className="resource-data">{Number(workload.currentWorkloadMinutes.toFixed(1))} / {workload.maxDailyWorkloadMinutes} мин</span><Progress size="small" percent={Math.min(100, workload.currentWorkloadMinutes / workload.maxDailyWorkloadMinutes * 100)} showInfo={false} strokeColor="var(--crm-saddle)" /></> : <span>Нагрузка недоступна</span>)}
              {grouping === 'arenas' && <span className="resource-data">Пик за день: {occupancy?.find(a => a.arenaId === resource.id)?.occupied ?? peakOccupancy(rows, start, end)} / {arena?.maxRidersCapacity ?? arena?.capacity ?? '—'} всадников</span>}
            </header>
            <div className="resource-lane" style={{ height }}
              onDragOver={event => { if (drag.current && canManage && !moving && !isDayOff) { event.preventDefault(); event.dataTransfer.dropEffect = 'move' } }}
              onDrop={event => {
                event.preventDefault()
                const source = drag.current; drag.current = null
                if (!source || !canManage || moving || isDayOff || grouping === 'trainers' && resource.id === 'unassigned') return
                if (grouping === 'horses' && !source.entry.horses.some(h => h.id === resource.id)) return
                const minutes = Math.round(((event.clientY - event.currentTarget.getBoundingClientRect().top) / scale - source.offset) / 15) * 15
                const at = start + minutes * 60000, until = at + (+new Date(source.entry.endTime) - +new Date(source.entry.startTime))
                if (at < start || until > end) return
                onMove(source.entry, { startTime: new Date(at).toISOString(), endTime: new Date(until).toISOString(), trainerId: grouping === 'trainers' ? resource.id : source.entry.trainerId, arenaId: grouping === 'arenas' ? resource.id : source.entry.arenaId })
              }}>
              {slots.map(at => {
                const key = `${grouping}:${resource.id}:${at}`
                const values: Partial<TriadValues> = { startTime: DateTime.fromMillis(at, { zone: CLUB_TIME_ZONE }).toFormat("yyyy-MM-dd'T'HH:mm"), endTime: DateTime.fromMillis(Math.min(at + 3600000, end), { zone: CLUB_TIME_ZONE }).toFormat("yyyy-MM-dd'T'HH:mm"),
                  ...(grouping === 'trainers' ? { trainerId: resource.id } : grouping === 'horses' ? resource.id === 'unassigned' ? {} : { horseId: resource.id } : { arenaId: resource.id }) }
                return <Popover key={key} trigger="click" open={quick === key} onOpenChange={open => { if (!open) setQuick(undefined) }} placement="bottom" arrow={false} autoAdjustOverflow destroyOnHidden
                  content={quick === key ? <div onKeyDown={event => { if (event.key === 'Escape') { setQuick(undefined); quickAnchor.current?.focus() } }}>{renderQuick(values, () => setQuick(undefined))}</div> : null}>
                  <button type="button" className="resource-slot" style={{ top: (at - start) / 60000 * scale, height: Math.min(15, (end - at) / 60000) * scale }}
                    disabled={!canManage || moving || isDayOff || grouping === 'trainers' && resource.id === 'unassigned' || at + 3600000 > end || rests.some(r => r.from < at + 900000 && r.to > at)}
                    onClick={event => { quickAnchor.current = event.currentTarget; setQuick(key) }} aria-label={`Забронировать: ${resource.name}, ${DateTime.fromMillis(at, { zone: CLUB_TIME_ZONE }).toFormat('HH:mm')}`} />
                </Popover>
              })}
              {window && !compact && <div className="resource-window-hint" style={{ top: (window.start - start) / 60000 * scale + 2, height: 60 * scale - 4 }}><strong>＋ Окно тренера · 60 мин</strong><small>{dayClock(window.start)}–{dayClock(window.end)} · Новая запись</small><button type="button" className="resource-window-action" disabled={!canManage || moving} aria-label={`Записать: ${resource.name}, ${dayClock(window.start)}`} onClick={() => onBook({ trainerId: window.trainerId, startTime: windowStart(window) })}>+</button></div>}
              {rests.map(rest => <div key={rest.id} className="resource-rest" style={{ top: (Math.max(start, rest.from) - start) / 60000 * scale, height: (Math.min(end, rest.to) - Math.max(start, rest.from)) / 60000 * scale }} title={`Отдых ${rest.rest} мин, до ${DateTime.fromMillis(rest.to, { zone: CLUB_TIME_ZONE }).toFormat('HH:mm')}`}><span>Отдых {rest.rest} мин</span></div>)}
              {placed.map(({ entry, lane, lanes }) => {
                const text = eventSummary(entry)
                return <Tooltip key={entry.id} title={text} trigger={['hover', 'focus']}><button type="button" className={`resource-booking ${entry.completed ? 'resource-booking--completed' : !entry.active ? 'resource-booking--cancelled' : ''}`}
                  style={{ top: (Math.max(start, +new Date(entry.startTime)) - start) / 60000 * scale + 2, height: Math.max(0, (Math.min(end, +new Date(entry.endTime)) - Math.max(start, +new Date(entry.startTime))) / 60000 * scale - 4), left: `${lane / lanes * 100}%`, width: `calc(${100 / lanes}% - 4px)` }}
                  draggable={canManage && !moving && entry.active && !entry.completed}
                  aria-busy={moving} onDragStart={event => {
                    setQuick(undefined); suppressClick.current = true
                    drag.current = { entry, offset: (event.clientY - event.currentTarget.getBoundingClientRect().top) / scale }
                    event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', entry.id)
                  }} onDragEnd={() => { drag.current = null; globalThis.setTimeout(() => { suppressClick.current = false }, 0) }}
                  aria-label={text} onClick={() => { if (!suppressClick.current) onOpen(entry) }}>
                  <ScheduleEventContent entry={entry} showTrainer={grouping !== 'trainers'} />
                </button></Tooltip>
              })}
            </div>
          </section>
        })}
      </div>
    </div>
    {canManage && <Button disabled={isDayOff} className="resource-book-action" onClick={() => onBook({ startTime: `${date}T${hours.openTime}` })}>Выбрать время бронирования</Button>}
    </div>
  </div>
}
