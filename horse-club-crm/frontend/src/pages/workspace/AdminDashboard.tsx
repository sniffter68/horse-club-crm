import { useState } from 'react'
import { Alert, Button, Card, Empty, List, Progress, Segmented, Select, Spin, Statistic, Tag, Typography } from 'antd'
import { DateTime } from 'luxon'
import { ChevronDown } from 'lucide-react'
import { PendingLeads } from '../dashboard/PendingLeads'
import { Link, useSearchParams } from 'react-router-dom'
import { usePermissions } from '../../modulePermissions'
import { QuickActions } from '../dashboard/QuickActions'
import { PeriodClosingButton } from '../cash-desk/PeriodClosingModal'
import { LessonPaymentBadge } from '../schedule/LessonPayments'
import { DailyAlerts, DailyMetrics, DailyWorkloads } from './DailyDashboard'
import { useDashboardDaily, useDailyLessonActions, dashboardTime } from './useDashboardDaily'
import './dashboard-v2.css'
import { useWorkspace } from './useWorkspace'
import type { AdminSummary } from './types'
import './workspace.css'
import { ClubIcon } from '../../components/ClubIcon'
import { ShiftConditions } from './ShiftConditions'

const rub = (value: number | string) => Number(value).toLocaleString('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 2 })
const localTime = (value: string) => DateTime.fromISO(value, { zone: 'Europe/Moscow' }).toFormat('dd.MM HH:mm')
const actionNames: Record<string, string> = { LESSON_CREATED: 'Создано занятие', LESSON_RESCHEDULED: 'Перенесено занятие', LESSON_COMPLETED: 'Занятие проведено', LESSON_NO_SHOW: 'Отмечена неявка', LESSON_CANCELLED: 'Отменено занятие', SERVICE_CANCELLED: 'Отменена услуга', PAYMENT_RECEIVED: 'Принята оплата', LESSON_ONE_OFF_PAYMENT: 'Принята оплата занятия' }
const statusNames = { SCHEDULED: 'Запланировано', COMPLETED: 'Проведено', NO_SHOW: 'Неявка', CANCELLED: 'Отменено' }

export function AdminDashboardPage() {
  const { data, error, loading, refresh } = useWorkspace<AdminSummary>('admin-summary')
  const [params, setParams] = useSearchParams()
  const period = params.get('period') === 'week' ? 'Неделя' : 'Сегодня'
  const trainer = params.get('trainer') || undefined
  const arena = params.get('arena') || undefined
  const filter = (key: string, value?: string) => setParams(current => { const next = new URLSearchParams(current); if (value) next.set(key, value); else next.delete(key); return next })
  const setPeriod = (value: string) => filter('period', value === 'Неделя' ? 'week' : undefined)
  const setTrainer = (value?: string) => filter('trainer', value)
  const setArena = (value?: string) => filter('arena', value)
  const daily = useDashboardDaily()
  const [showAllToday, setShowAllToday] = useState(false)
  const refreshAll = () => { refresh(); daily.refresh() }
  const lessonActions = useDailyLessonActions(refreshAll, Boolean(daily.data && !daily.error))
  const [actionsExpanded, setActionsExpanded] = useState(false)
  const permissions = usePermissions()
  if (loading) return <div className="workspace-loading"><Spin aria-label="Загрузка сводки" /></div>
  if (error || !data) return <Alert type="error" showIcon message={error || 'Сводка недоступна'} action={<Button onClick={refresh}>Повторить</Button>} />
  const trainers = [...new Map(data.week.flatMap(({ trainer }) => trainer ? [[trainer.id, trainer] as const] : [])).values()]
  const arenas = [...new Map(data.week.flatMap(row => row.arena ? [[row.arena.id, row.arena] as const] : [])).values()]
  const lessons = (period === 'Сегодня' ? data.today : data.week).filter(row => (!trainer || row.trainer?.id === trainer) && (!arena || row.arena?.id === arena))
  const upcoming = new Map((daily.data?.upcomingLessons ?? []).map(row => [row.id, row]))
  const ranked = period === 'Сегодня' ? [...lessons].sort((a,b) => Number(upcoming.has(b.id)) - Number(upcoming.has(a.id))) : lessons
  const visibleLessons = period === 'Сегодня' && !showAllToday ? ranked.slice(0, 4) : ranked
  const finance = permissions.canRead('CASHBOX') ? data.finance : null
  const latestAction = data.actions.reduce<AdminSummary['actions'][number] | undefined>((latest, row) => !latest || Date.parse(row.createdAt) > Date.parse(latest.createdAt) ? row : latest, undefined)
  const percent = finance && Number(finance.accrued) > 0 ? Math.min(100, Math.round(Number(finance.paid) / Number(finance.accrued) * 100)) : 0
  return <section className="admin-workspace admin-workspace-v21 dashboard-v2 gap-6" aria-label="Рабочее место администратора">
    <header className="workspace-toolbar shift-welcome"><div className="daily-heading"><Typography.Title level={2}>Главная панель</Typography.Title><div className="daily-heading-meta"><ShiftConditions />{daily.data?.workDay && <span>Рабочий день {dashboardTime(daily.data.workDay.openAt)}–{dashboardTime(daily.data.workDay.closeAt)}</span>}{daily.data?.generatedAt && <span className="daily-updated">Обновлено {dashboardTime(daily.data.generatedAt)}</span>}</div></div><div className="workspace-welcome-meta"><PeriodClosingButton /><Button onClick={refreshAll}>Обновить сводку</Button></div></header>
    <QuickActions compact onSaved={refreshAll} shifts={(daily.data?.onDutyStaff ?? []).map(row => ({ ...row, date: '' }))} />
    {daily.error && <Alert showIcon type="warning" message="Оперативная сводка недоступна" description={daily.data ? 'Показаны данные последней успешной загрузки. Расписание и заявки доступны отдельно.' : 'Расписание, заявки и месячные показатели доступны отдельно.'} action={<Button size="small" onClick={() => daily.refresh()}>Повторить</Button>} />}
    {lessonActions.feedback}
    <DailyMetrics data={daily.data} loading={daily.loading} />
    <div className="admin-workspace-columns daily-command-grid">
      <Card className="workspace-main-card workspace-schedule-card" title={<div className="workspace-panel-heading"><ClubIcon name="calendar" width={24} height={24} /><div><span>{period === 'Сегодня' ? (upcoming.size ? 'Ближайшие тренировки на сегодня' : 'Тренировки на сегодня') : 'Тренировки на неделю'}</span><small>{DateTime.fromISO(data.date, { zone: 'Europe/Moscow' }).setLocale('ru').toFormat('d MMMM')} · {lessons.length} занятий по фильтру</small></div></div>} extra={<Link to="/schedule">Расписание →</Link>}>
        <div className="workspace-schedule-controls">
          <Segmented size="small" options={['Сегодня', 'Неделя']} value={period} onChange={setPeriod} />
          <div className="workspace-schedule-filters">
            <Select size="small" virtual={false} aria-label="Фильтр по тренерам" value={trainer ?? ''} options={[{ value: '', label: 'Все тренеры' }, ...trainers.map(row => ({ value: row.id, label: row.name }))]} onChange={value => setTrainer(value || undefined)} />
            <Select size="small" virtual={false} aria-label="Фильтр по площадкам" value={arena ?? ''} options={[{ value: '', label: 'Все площадки' }, ...arenas.map(row => ({ value: row.id, label: row.name }))]} onChange={value => setArena(value || undefined)} />
          </div>
        </div>
        {lessons.length ? <div className="workspace-lesson-list">
          <div className="workspace-lesson-head" aria-hidden="true"><span>Время</span><span>Занятие / участники</span><span>Статус</span><span>Действие</span></div>
          {visibleLessons.map(lesson => <article className="workspace-lesson" key={lesson.id}>
            <time dateTime={lesson.startTime}>{period === 'Неделя' && <small>{DateTime.fromISO(lesson.startTime, { zone: 'Europe/Moscow' }).toFormat('dd.MM')}</small>}{DateTime.fromISO(lesson.startTime, { zone: 'Europe/Moscow' }).toFormat('HH:mm')}–{DateTime.fromISO(lesson.endTime, { zone: 'Europe/Moscow' }).toFormat('HH:mm')}</time>
            <div className="workspace-lesson__details"><strong>{upcoming.get(lesson.id)?.service.title || upcoming.get(lesson.id)?.service.name || lesson.bookings.map(row => row.client?.name).filter(Boolean).join(', ') || 'Всадник не назначен'}</strong><div>{upcoming.has(lesson.id) && <>{lesson.bookings.map(row => row.client?.name).filter(Boolean).join(', ')} · </>}{lesson.trainer?.name ?? 'Без тренера'}{lesson.arena?.name ? ` · ${lesson.arena.name}` : ''} <span className="workspace-lesson-horse"><ClubIcon name="horse" /><span>{lesson.bookings.map(row => row.horse?.name).filter(Boolean).join(', ') || 'Без лошади'}</span></span></div></div>
            <div className="workspace-lesson-status"><Tag color={lesson.status === 'COMPLETED' ? 'success' : lesson.status === 'CANCELLED' || lesson.status === 'NO_SHOW' ? 'error' : 'default'}>{statusNames[lesson.status]}</Tag>{lesson.status === 'SCHEDULED' && <Tag color={lesson.bookings.length && lesson.bookings.every(row => row.clientConfirmed) ? 'success' : 'warning'}>{lesson.bookings.length && lesson.bookings.every(row => row.clientConfirmed) ? 'Подтверждено' : 'Ждём подтверждения'}</Tag>}{permissions.canRead('CASHBOX') && upcoming.get(lesson.id) && <LessonPaymentBadge lesson={upcoming.get(lesson.id)!} />}</div><div className="daily-lesson-action">{upcoming.has(lesson.id) && lesson.status === 'SCHEDULED' && lessonActions.canWrite && <Button size="small" disabled={lessonActions.busy || lessonActions.isClosed(lesson.startTime)} loading={lessonActions.pending === lesson.id} onClick={() => void lessonActions.update(lesson.id, lesson.startTime, 'COMPLETED')}>Завершено</Button>}</div>
          </article>)}
        </div> : <Empty description="Нет занятий с выбранными фильтрами" />}
        <div className="workspace-panel-footer">{period === 'Сегодня' && ranked.length > 4 && <Button type="link" size="small" aria-expanded={showAllToday} onClick={() => setShowAllToday(x => !x)}>{showAllToday ? 'Свернуть список' : `Показать все ${ranked.length}`}</Button>}<Link to="/schedule">Открыть расписание <span aria-hidden="true">→</span></Link></div>
      </Card>
      <div className="workspace-side">
        <Card className="workspace-main-card workspace-attention-card" title={<div className="workspace-panel-heading"><ClubIcon name="tasks" width={24} height={24} /><span>Требуют внимания</span>{Boolean(daily.data?.alerts?.length) && <Tag color="warning">{daily.data?.alerts.length}</Tag>}</div>} extra={<Link to="/schedule">Расписание →</Link>}>
          <DailyAlerts data={daily.data} actions={lessonActions} />
          <Link className="workspace-attention-row" to="/schedule"><span className="workspace-attention-icon"><ClubIcon name="attendance" width={24} height={24} /></span><span><strong>Подтвердить записи</strong><small>Ближайшие 24 часа</small></span><b>{data.kpi.awaitingConfirmation}</b></Link>
          {data.unconfirmed.length > 0 && <details className="workspace-attention-details"><summary>Без подтверждения в ближайшие 24 часа</summary>{data.unconfirmed.map(row => <p key={row.id}>{localTime(row.startTime)} · {row.trainer?.name ?? 'Без тренера'} · {row.bookings.filter(b => !b.clientConfirmed).map(b => b.client?.name).join(', ')}</p>)}</details>}
        </Card>
        <PendingLeads compact leads={data.leadRequests} loading={loading} onProcessed={refreshAll} />
      </div>
    </div>
    <DailyWorkloads data={daily.data} loading={daily.loading} />
    <div className="workspace-kpis daily-secondary-kpis">{([
      ['Занятий сегодня', data.kpi.lessonsToday, '/schedule', 'Открыть расписание', 'calendar'],
      ['Активных всадников', data.kpi.activeRiders, '/clients', 'Открыть клиентов', 'clients'],
      ['Ожидают подтверждения', data.kpi.awaitingConfirmation, '/schedule', 'Проверить записи', 'attendance'],
      ['Новые заявки', data.kpi.newLeads, '/leads', 'Открыть заявки', 'notifications'],
    ] as const).map(([title, value, to, hint, icon]) => <Link key={title} to={to} className="crm-card-link workspace-kpi-link" aria-label={`${title} — ${hint}`}>
      <Card><Statistic className="tabular-nums" title={<span className={`workspace-kpi-label${icon === 'attendance' ? ' workspace-kpi-label--confirmation' : ''}`}><span>{icon === 'attendance' ? <><span>Ожидают</span>{' '}<span className="workspace-kpi-confirmation-word">подтверждения</span></> : title}</span><span className="workspace-kpi-icon"><ClubIcon name={icon} width={26} height={26} /></span></span>} value={value} /><span className="workspace-kpi-hint">{hint}</span></Card>
    </Link>)}</div>
        {finance && <Card className="workspace-main-card workspace-finance-card" title={<div className="workspace-panel-heading"><ClubIcon name="wallet" width={24} height={24} /><div><span>Финансы за месяц</span><small>{DateTime.fromISO(data.date, { zone: 'Europe/Moscow' }).setLocale('ru').toFormat('LLLL yyyy')}</small></div></div>}>
          <div className="workspace-finance-body">
            <div className="workspace-finance-progress"><span>Собрано оплат</span><strong>{percent}%</strong></div><Progress className="monthly-payment-progress" percent={percent} showInfo={false} aria-label="Собрано оплат" />
            <dl className="workspace-finance">{([['Начислено', finance.accrued], ['Оплачено', finance.paid], ['Задолженность', finance.debt]] as const).map(([label, value]) => <div key={label} className={label === 'Задолженность' ? 'workspace-debt-value' : undefined}><dt>{label}</dt><dd>{rub(value)}</dd></div>)}</dl>
            <dl className="workspace-finance-secondary">{([['Основная касса', finance.mainBalance], ['Касса постоя', finance.boardingBalance], ['Признанная выручка по абонементам', finance.recognizedMembershipRevenue]] as const).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{rub(value)}</dd></div>)}</dl>
          </div>
          {permissions.canRead('CASHBOX') && <div className="workspace-panel-footer"><Link to="/finance">Открыть финансы <span aria-hidden="true">→</span></Link></div>}
        </Card>}
    <Card className="workspace-actions-card">
      <h3 className="workspace-actions-heading"><button type="button" id="shift-actions-toggle" className="workspace-actions-toggle" aria-expanded={actionsExpanded} aria-controls="shift-actions-list" onClick={() => setActionsExpanded(expanded => !expanded)}>
        <span className="workspace-actions-summary"><span className="club-icon-label"><ClubIcon name="tasks" />Журнал действий смены<Tag className="tabular-nums">{data.actions.length}</Tag></span>
          {latestAction && <span className="workspace-actions-preview">{actionNames[latestAction.action] || latestAction.action} · {localTime(latestAction.createdAt)} · {latestAction.actorName}</span>}
        </span>
        <span className="workspace-actions-indicator">{actionsExpanded ? 'Свернуть' : 'Развернуть'}<ChevronDown size={18} strokeWidth={1.75} aria-hidden="true" style={{ transform: actionsExpanded ? 'rotate(180deg)' : undefined }} /></span>
      </button></h3>
      <div id="shift-actions-list" role="region" aria-labelledby="shift-actions-toggle" hidden={!actionsExpanded} className="workspace-actions-list max-h-80 overflow-y-auto" tabIndex={0}>
        <List dataSource={data.actions} locale={{ emptyText: 'Действий пока нет' }} renderItem={row => <List.Item><div><strong>{actionNames[row.action] || row.action}</strong><div className="tabular-nums">{localTime(row.createdAt)} · {row.actorName}</div></div></List.Item>} />
      </div>
    </Card>
  </section>
}

