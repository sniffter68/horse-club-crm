import { Button } from 'antd'
import { CloseOutlined, RightOutlined } from '@ant-design/icons'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { formatLessonInterval } from './time'
import { dayClock, paymentCaption, paymentTone } from './scheduleOverview'
import { eventSummary, eventTime, eventTrainer } from './scheduleEventPresentation'
import { entryStatusLabel, type ScheduleEntry } from './triad'
import { calendarEntryId, lessonCount, type CalendarBlock } from './calendarBlocks'

export function ScheduleGroupContent({ block, open, onOpen, onClose, onEntry }: {
  block: CalendarBlock; open: boolean; onOpen: () => void; onClose: () => void; onEntry: (entry: ScheduleEntry) => void
}) {
  const anchor = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const range = `${dayClock(Date.parse(block.start))}–${dayClock(Date.parse(block.end))}`
  const title = `${range} · ${lessonCount(block.entries.length)}`
  useEffect(() => {
    const target = anchor.current?.closest<HTMLElement>('.fc-event')
    if (target) { target.title = title; target.setAttribute('aria-label', title); target.setAttribute('aria-haspopup', 'dialog'); target.setAttribute('aria-expanded', String(open)) }
  }, [title, open])
  // A fixed portal deliberately avoids the calendar's nested clipping/scroll containers.
  // Compute placement even with reduced motion (no transition-dependent alignment).
  useLayoutEffect(() => {
    if (!open || !list.current || !anchor.current) return
    const popup = list.current, target = anchor.current
    const position = () => {
      const rect = target.getBoundingClientRect()
      const width = popup.offsetWidth, height = popup.offsetHeight
      const gap = 10, pad = 12
      const right = rect.right + gap, left = rect.left - width - gap
      const preferredX = right + width + pad <= window.innerWidth ? right : left >= pad ? left : rect.left + rect.width / 2 - width / 2
      const preferredY = rect.top
      popup.style.left = `${Math.max(pad, Math.min(preferredX, window.innerWidth - width - pad))}px`
      popup.style.top = `${Math.max(pad, Math.min(preferredY, window.innerHeight - height - pad))}px`
    }
    position()
    const observer = new ResizeObserver(position)
    observer.observe(popup)
    window.addEventListener('resize', position)
    document.addEventListener('scroll', position, true)
    return () => { observer.disconnect(); window.removeEventListener('resize', position); document.removeEventListener('scroll', position, true) }
  }, [open, block.id])
  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() => list.current?.querySelector<HTMLButtonElement>('.schedule-group-choice')?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(frame)
  }, [open])
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return
      if (!list.current?.contains(event.target) && !anchor.current?.closest('.fc-event')?.contains(event.target)) onClose()
    }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
  }, [open, onClose])
  const close = () => { onClose(); anchor.current?.closest<HTMLElement>('.fc-event')?.focus({ preventScroll:true }) }
  const content = <div ref={list} className="schedule-overlap-popup" role="dialog" aria-label={title} onClick={event => event.stopPropagation()} onKeyDown={event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() }
  }}>
    <div className="schedule-overlap-popup-header"><div><strong>{title}</strong><small>{formatLessonInterval(block.start, block.end)} · Выберите занятие</small></div><Button type="text" size="small" aria-label="Закрыть список занятий" icon={<CloseOutlined />} onClick={close} /></div>
    <div className="schedule-overlap-choices">{block.entries.map(entry => <button key={calendarEntryId(entry)} type="button" className="schedule-group-choice" data-schedule-entry-id={calendarEntryId(entry)} aria-label={eventSummary(entry)} onClick={() => { onClose(); onEntry(entry) }}>
      <div className="schedule-group-choice-top"><strong>{entry.riders.join(', ') || 'Нет участников'}</strong>{paymentCaption(entry.paymentSummary) && <span className={`schedule-event-payment schedule-event-payment--${paymentTone(entry.paymentSummary)}`}>● {paymentCaption(entry.paymentSummary)}</span>}</div>
      <span>{eventTime(entry)} · {eventTrainer(entry)} · {entry.horses.map(horse => horse.name).join(', ') || 'Без лошади'}</span>
      <small>{[entry.arenaName, entryStatusLabel(entry)].filter(Boolean).join(' · ')}</small><RightOutlined aria-hidden="true" />
    </button>)}</div>
  </div>
  return <>
    <div ref={anchor} className={`schedule-overlap-block${open ? ' is-selected' : ''}`} data-schedule-entry-count={block.entries.length} data-schedule-entry-ids={block.entries.map(calendarEntryId).join(' ')} title={title} onClick={onOpen}>
      <div className="schedule-overlap-line"><span>{dayClock(Date.parse(block.start))} ·</span><strong className="schedule-overlap-count">{lessonCount(block.entries.length)}</strong><strong className="schedule-overlap-count-short">{lessonCount(block.entries.length, true)}</strong><RightOutlined aria-hidden="true" /></div>
      <span className="schedule-overlap-preview">{block.entries[0].riders[0] || 'Нет участников'}</span>
      <span className="schedule-overlap-more">Ещё {block.entries.length - 1} · раскрыть</span>
      <div className="schedule-overlap-dots">{block.entries.map(entry => <span key={calendarEntryId(entry)} className={`schedule-tone-${paymentTone(entry.paymentSummary)}`} title={paymentCaption(entry.paymentSummary) || 'Оплата не указана'} />)}</div>
    </div>
    {open && createPortal(content, document.body)}
  </>
}
