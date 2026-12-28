import { useEffect, useRef } from 'react'
import { entryStatusLabel, type ScheduleEntry } from './triad'
import { calendarEntryId } from './calendarBlocks'
import { eventSummary, eventTime, eventTrainer } from './scheduleEventPresentation'
import { paymentCaption, paymentTone, shortTrainerName } from './scheduleOverview'

export function ScheduleEventContent({ entry, showTrainer = true, week = false }: { entry: ScheduleEntry; showTrainer?: boolean; week?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const summary = eventSummary(entry)
  const compact = +new Date(entry.endTime) - +new Date(entry.startTime) <= 30 * 60_000
  const tiny = +new Date(entry.endTime) - +new Date(entry.startTime) <= 15 * 60_000
  const [startTime, endTime] = eventTime(entry).split(' - ')
  const payment = paymentCaption(entry.paymentSummary)
  const tone = paymentTone(entry.paymentSummary)
  const riderCount = entry.participantsCount ?? entry.riders.length
  const lifecycleTone = entry.completed ? 'completed' : entry.status.toLowerCase() === 'no_show' ? 'missed' : 'cancelled'
  useEffect(() => {
    const event = ref.current?.closest<HTMLElement>('.fc-event')
    if (event) { event.title = summary; event.setAttribute('aria-label', summary) }
  }, [summary])
  const horse = entry.horses.map(horse => horse.name).join(', ') || 'Без лошади'
  const trainer = eventTrainer(entry)
  const meta = [horse, showTrainer ? trainer : undefined, entry.arenaName].filter(Boolean).join(' · ')
  return <div ref={ref} className={`schedule-event-content schedule-event-v2${compact ? " schedule-event-v2--short" : ""}${tiny ? " schedule-event-v2--tiny" : ""}`} data-schedule-entry-count={1} data-schedule-entry-ids={calendarEntryId(entry)} title={summary}>
    <div className="schedule-event-header">
      <span className="schedule-event-time">{entry.completed && <span className="schedule-event-status--completed" aria-hidden="true">✓ </span>}{!entry.active && <span className={`schedule-event-status--${lifecycleTone}`} aria-hidden="true">{lifecycleTone === 'missed' ? '! ' : '× '}</span>}{startTime}{!week && <span className="schedule-event-end">–{endTime}</span>}</span>
      {payment && <span className={`schedule-event-payment schedule-event-payment--${tone}`} title={entry.paymentSummary}><span aria-hidden="true" className="schedule-payment-dot" /><span className="schedule-payment-label">{payment}</span></span>}
    </div>
    {compact ? <div className="schedule-event-short-main"><div className="schedule-event-rider"><span className="schedule-event-rider-name">{entry.riders[0] || 'Нет участников'}</span>{riderCount > 1 && <span className="schedule-event-count"> · {riderCount} чел.</span>}</div><span className="schedule-event-short-details"><span className="schedule-event-horse" title={horse}>{horse}</span><span className="schedule-event-short-extra"> · {showTrainer ? trainer : entry.arenaName}</span></span></div> : <div className="schedule-event-rider"><span className="schedule-event-rider-name">{entry.riders[0] || 'Нет участников'}</span>{riderCount > 1 && <span className="schedule-event-count"> · {riderCount} чел.</span>}</div>}
    <div className="schedule-event-meta" title={meta}>{!compact && <span className="schedule-event-horse" title={horse}>{horse}</span>}{showTrainer && <> · <span className="schedule-event-trainer" title={trainer}>{week && entry.trainerName.trim() ? shortTrainerName(trainer) : trainer}</span></>}{entry.arenaName && <> · <span className="schedule-event-arena">{entry.arenaName}</span></>}</div>
    {(!entry.active || entry.completed) && <div className={`schedule-event-status schedule-event-status--${lifecycleTone}`}>{entryStatusLabel(entry)}</div>}
  </div>
}
