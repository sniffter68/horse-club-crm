import { useEffect, useRef, type CSSProperties } from 'react'
import { entryStatusLabel, type ScheduleEntry } from './triad'
import { eventSummary, eventTime, eventTrainer } from './scheduleEventPresentation'
import { lessonAccent } from '../../components/lessonAccent'

export function ScheduleEventContent({ entry, trainerColor }: { entry: ScheduleEntry; trainerColor?: string | null }) {
  const ref = useRef<HTMLDivElement>(null)
  const summary = eventSummary(entry)
  const [startTime, endTime] = eventTime(entry).split(' - ')
  const payment = entry.paymentSummary
  const paymentTone = payment === 'Оплачено' || payment === 'По абонементу' ? 'paid' : payment === 'Не оплачено' ? 'unpaid' : 'partial'
  const accent = trainerColor && /^#[0-9a-f]{6}$/i.test(trainerColor)
    ? { '--lesson-accent': trainerColor } as CSSProperties
    : entry.trainerId ? lessonAccent(entry.trainerId) : undefined
  const riderCount = entry.participantsCount ?? entry.riders.length
  const lifecycleTone = entry.completed ? 'completed' : entry.status.toLowerCase() === 'no_show' ? 'missed' : 'cancelled'
  useEffect(() => {
    // FullCalendar owns the clickable element; keep its tooltip/name current after updates.
    const event = ref.current?.closest<HTMLElement>('.fc-event')
    if (event) { event.title = summary; event.setAttribute('aria-label', summary) }
  }, [summary])
  return <div ref={ref} className="schedule-event-content" title={summary} style={accent}>
    <div className="schedule-event-header">
      <span className="schedule-event-time">{startTime}<span className="schedule-event-end"> - {endTime}</span></span>
      {payment && <span className={`schedule-event-payment schedule-event-payment--${paymentTone}`} title={payment}>{payment}</span>}
    </div>
    <div className="schedule-event-rider"><span className="schedule-event-rider-name">{entry.riders[0] || 'Нет участников'}</span>{riderCount > 1 && <span className="schedule-event-count"> · {riderCount} чел.</span>}</div>
    {(!entry.active || entry.completed) && <div className={`schedule-event-status schedule-event-status--${lifecycleTone}`}>{entryStatusLabel(entry)}</div>}
    <div className="schedule-event-horse"><span className="schedule-event-label">{entry.horses.length ? 'Лошадь: ' : ''}</span>{entry.horses.map(horse => horse.name).join(', ') || 'Без лошади'}</div>
    <div className="schedule-event-trainer"><span className="schedule-event-label">{entry.trainerName ? 'Тренер: ' : ''}</span>{eventTrainer(entry)}</div>
    <div className="schedule-event-meta">{[entry.discipline, entry.arenaName].filter(Boolean).join(' · ')}</div>
  </div>
}
