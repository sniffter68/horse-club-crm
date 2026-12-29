import { useState, type ReactNode } from 'react'
import { Button, Card, Progress, Tag } from 'antd'
import { Link } from 'react-router-dom'
import { ClubIcon } from '../../components/ClubIcon'
import { usePermissions } from '../../modulePermissions'
import { LessonPaymentBadge } from '../schedule/LessonPayments'
import { dashboardTime, type DailyDashboardSummary, type useDailyLessonActions } from './useDashboardDaily'

const money = (value: string | number | undefined) => value == null || value === '' || !Number.isFinite(Number(value)) ? '—' : Number(value).toLocaleString('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 0, maximumFractionDigits: 2 })
const line = (label: string, value: string | number, className = '') => <div className="daily-line"><span>{label}</span><b className={className}>{value}</b></div>
const metric = (title: string, icon: Parameters<typeof ClubIcon>[0]['name'], to: string, body: ReactNode, label: string) =>
  <Link className="daily-metric-link" to={to} aria-label={label}><Card className="daily-metric"><div className="daily-metric-title"><ClubIcon name={icon} width={16} height={16} />{title}<span aria-hidden="true">↗</span></div>{body}</Card></Link>

export function DailyMetrics({ data, loading }: { data?: DailyDashboardSummary; loading: boolean }) {
  const permissions = usePermissions()
  const lessons = data?.todayLessons, cash = data?.cashboxSummary, horses = data?.horsesStatus
  const unavailable = <div className="daily-unavailable">{loading ? 'Загрузка…' : 'Данные недоступны'}</div>
  const percent = lessons?.total ? Math.min(100, Math.round(100 * lessons.completed / lessons.total)) : 0
  return <div className="daily-metrics" aria-label="Показатели дня">
    {permissions.canRead('SCHEDULE') && metric('Тренировки сегодня', 'attendance', '/schedule', lessons ? <>
      <div className="daily-number">{lessons.completed} <small>/ {lessons.total}</small></div>
      <Progress percent={percent} showInfo={false} aria-label="Прогресс тренировок" strokeColor="var(--crm-success)" />
      {line('Проведено', `${lessons.completed} · ${percent}%`)}{line('Отменено', lessons.cancelled)}
    </> : unavailable, 'Тренировки сегодня — открыть расписание')}
    {permissions.canRead('CASHBOX') && metric('Баланс кассы', 'wallet', '/cash-desk', cash ? <>
      <div className="daily-cash-lines">{line('Наличные', money(cash.cash))}{line('Карта владельца', money(cash.card))}{line('Расчётный счёт', money(cash.bankAccount))}</div>
      <div className="daily-cash-turnover">{line('Выручка сегодня', money(cash.revenueToday), 'daily-income')}{line('Расходы сегодня', money(cash.expensesToday), 'daily-outcome')}</div>
    </> : unavailable, 'Баланс кассы — открыть кассу')}
    {permissions.canRead('STABLES') && metric('Поголовье и здоровье', 'horse', '/horses', horses ? <>
      <div className="daily-number">{horses.total} <small>лошадей</small></div>
      <div className="daily-status-tags"><Tag color="success">Здоровы {horses.healthy}</Tag><Tag color={horses.treatment ? 'warning' : 'default'}>Лечение {horses.treatment}</Tag><Tag color={horses.quarantine ? 'error' : 'default'}>Карантин {horses.quarantine}</Tag></div>
      {permissions.canRead('VETERINARY') && data?.pendingVetAlerts != null && <small className="daily-vet">Ветпроцедур к контролю: {data.pendingVetAlerts}</small>}
    </> : unavailable, 'Поголовье и здоровье — открыть список лошадей')}
    {permissions.canRead('STAFF_PAYROLL') && metric('Персонал на смене', 'trainer', '/staff', data?.activeShifts != null ? <>
      <div className="daily-number">{data.activeShifts} <small>на смене</small></div>
      <div className="daily-staff">{data.onDutyStaff?.length ? data.onDutyStaff.map(person => <div key={person.id}><strong>{person.fullName}</strong><span>{person.roleTitle} · {person.startTime}–{person.endTime}</span></div>) : <small>Активных смен нет</small>}</div>
    </> : unavailable, 'Персонал на смене — открыть персонал и смены')}
  </div>
}

export function DailyAlerts({ data, actions }: { data?: DailyDashboardSummary; actions: ReturnType<typeof useDailyLessonActions> }) {
  const permissions = usePermissions()
  if (!permissions.canRead('SCHEDULE') || !data?.alerts?.length) return null
  return <div className="daily-alerts" aria-label="Занятия без отметки">
    {data.alerts.map(row => <article key={row.id} className="daily-alert">
      <div className="daily-alert-title"><Link to="/schedule" className="tabular-nums">{dashboardTime(row.startTime)}</Link><strong>{row.service.title || row.service.name}</strong></div>
      <div className="daily-alert-details">{row.bookings.map(booking => <span key={booking.id}><Link to={`/clients/edit/${booking.client.id}`}>{booking.client.name || [booking.client.firstName, booking.client.lastName].filter(Boolean).join(' ')}</Link>{booking.horse && <> · <Link to={`/horses/edit/${booking.horse.id}`}>{booking.horse.name}</Link></>}</span>)}{row.trainer?.name && <span>{row.trainer.name}</span>}</div>
      <div className="daily-alert-bottom"><div className="daily-alert-status"><Tag color="warning">Без отметки</Tag>{permissions.canRead('CASHBOX') && <LessonPaymentBadge lesson={row} />}</div>
      {actions.canWrite && <div className="daily-alert-buttons"><Button type="primary" size="small" disabled={actions.busy || actions.isClosed(row.startTime)} loading={actions.pending === row.id} onClick={() => void actions.update(row.id, row.startTime, 'COMPLETED')}>Был</Button><Button danger size="small" disabled={actions.busy || actions.isClosed(row.startTime)} onClick={() => void actions.update(row.id, row.startTime, 'NO_SHOW')}>Не явился</Button></div>}</div>
    </article>)}
  </div>
}

export function DailyWorkloads({ data, loading }: { data?: DailyDashboardSummary; loading: boolean }) {
  const permissions = usePermissions()
  const [expanded, setExpanded] = useState(false)
  if (!permissions.canRead('SCHEDULE') || !permissions.canRead('STABLES')) return null
  const rows = [...(data?.horseWorkloads ?? [])].sort((a,b) => b.loadPercent-a.loadPercent || a.horseName.localeCompare(b.horseName,'ru'))
  return <Card className="workspace-main-card daily-workloads" title={<div className="workspace-panel-heading"><ClubIcon name="horse" width={17} height={17} />Загрузка лошадей на сегодня</div>} extra={<Link to="/horses">Все лошади →</Link>}>
    {!data ? <small>{loading ? 'Загрузка…' : 'Данные нагрузки недоступны'}</small> : rows.length ? <>
      <div className="daily-load-grid">{(expanded ? rows : rows.slice(0,6)).map(row => <Link className="daily-load" to={`/horses/edit/${row.horseId}`} key={row.horseId}>
        {line(row.horseName, `${row.usedMinutes} / ${row.maxDailyMinutes} мин`)}
        <Progress aria-label={`Нагрузка ${row.horseName}`} percent={Math.max(0, Math.min(100,row.loadPercent))} showInfo={false} strokeColor={row.loadPercent >= 100 ? 'var(--crm-danger)' : row.loadPercent >= 75 ? 'var(--crm-warning)' : 'var(--crm-success)'} />
        <small>{row.remainingMinutes > 0 ? `До лимита: ${row.remainingMinutes} мин` : 'Суточный лимит исчерпан'}</small>
      </Link>)}</div>
      {rows.length > 6 && <Button type="link" size="small" className="daily-expand" aria-expanded={expanded} onClick={() => setExpanded(x=>!x)}>{expanded ? 'Свернуть список' : `Показать все ${rows.length}`}</Button>}
    </> : <small>Нет активных лошадей</small>}
  </Card>
}
