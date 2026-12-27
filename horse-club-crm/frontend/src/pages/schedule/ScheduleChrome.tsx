import { Button, Select, Spin } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import { useState } from 'react'
import { ClubIcon } from '../../components/ClubIcon'
import type { Trainer } from '../catalogs/types'
import type { ScheduleEntry } from './triad'
import { dayClock, daySummary, entriesForDay, scheduleWeek, trainerInitials, type TrainerWindow } from './scheduleOverview'

export function ScheduleWeekStrip({ date, entries, loading, onDate }: { date: string; entries: ScheduleEntry[]; loading: boolean; onDate: (date: string) => void }) {
  return <nav className="schedule-week-strip" aria-label="Дни недели">
    {scheduleWeek(date).map(day => {
      const iso = day.toISODate()!
      const count = entriesForDay(entries, iso).length
      return <button key={iso} type="button" className={iso === date ? 'schedule-week-day is-selected' : 'schedule-week-day'} aria-pressed={iso === date}
        aria-label={day.setLocale('ru').toFormat('EEEE, d MMMM')} onClick={() => onDate(iso)}>
        <span className="schedule-week-day__label"><span>{day.setLocale('ru').toFormat('ccc').replace('.', '')}</span> <b>{day.day}</b></span>
        {!loading && <span className="schedule-week-day__count">{count} зан.</span>}
      </button>
    })}
  </nav>
}

export function ScheduleDayPanel({ trainers, windows, dayEntries, loading, error, canBook, onBook }: {
  trainers: Trainer[]; windows: TrainerWindow[]; dayEntries: ScheduleEntry[]; loading: boolean; error?: string;
  canBook: boolean; onBook: (window: TrainerWindow) => void
}) {
  const [trainer, setTrainer] = useState<string>()
  const rows = windows.filter(window => !trainer || window.trainerId === trainer).slice(0, 3)
  const summary = daySummary(dayEntries)
  return <aside className="schedule-day-panel" aria-label="Ближайшие окна и сводка дня">
    <h2>Ближайшие окна</h2>
    <p className="schedule-secondary">Время тренеров · 60 минут</p>
    <Select aria-label="Тренер для ближайших окон" value={trainer} placeholder="Все тренеры" allowClear onChange={setTrainer} options={trainers.map(t => ({ label: t.fullName || t.name, value: t.id }))} />
    <div className="schedule-windows">
      {loading ? <Spin size="small" /> : error ? <p className="schedule-secondary" role="status">Не удалось проверить доступность тренеров</p> : !rows.length ? <p className="schedule-secondary">Нет ближайших окон на эту дату</p> : rows.map(window => <div key={window.trainerId} className="schedule-window-row">
        <span className="schedule-initials">{trainerInitials(window.trainerName)}</span>
        <div><strong>{dayClock(window.start)}–{dayClock(window.end)}</strong><small>{window.trainerName}</small></div>
        {canBook && <Button className="schedule-window-add" size="small" icon={<PlusOutlined />} aria-label={`Записать: ${window.trainerName}, ${dayClock(window.start)}`} onClick={() => onBook(window)} />}
      </div>)}
    </div>
    <h2>Сводка дня</h2>
    <dl className="schedule-day-summary">
      <div><dt>Всего занятий</dt><dd>{loading || error ? '—' : summary.total}</dd></div>
      <div><dt>Оплачено</dt><dd className="schedule-tone-paid">{loading || error ? '—' : summary.paid}</dd></div>
      <div><dt>Не оплачено</dt><dd className="schedule-tone-unpaid">{loading || error ? '—' : summary.unpaid}</dd></div>
      <div><dt>С предоплатой</dt><dd className="schedule-tone-partial">{loading || error ? '—' : summary.partial}</dd></div>
      {!loading && !error && summary.unknown > 0 && <div><dt>Оплата не указана</dt><dd>{summary.unknown}</dd></div>}
    </dl>
    <div className="schedule-availability-note"><strong><ClubIcon name="activity" /> Проверка доступности</strong><p>Свободную лошадь и манеж проверяем при записи.</p></div>
  </aside>
}
