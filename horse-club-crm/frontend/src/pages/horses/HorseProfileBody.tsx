import { ClubIcon } from '../../components/ClubIcon'
import { useEffect, useState, type ReactNode } from 'react'
import { useCustom, type HttpError } from '@refinedev/core'
import { Alert, Button, Empty, List, Progress, Space, Tag, Typography } from 'antd'
import { Link } from 'react-router-dom'
import { ProfileSection, ProfileFields } from '../cards/ProfileDetails'
import { API_URL } from '../../httpClient'
import { isUuid } from '../../uuid'
import { dateOnly, dateTime, personName } from '../cards/format'
import { money } from '../catalogs/format'
import { horseAnimalTypeLabels } from './animalType'
import { horseServiceSettings } from './serviceAvailability'
import { HorseProfileTabs } from './HorseProfileTabs'
import { horseCategory, workloadDisplay } from './horseCatalogView'
import type { HorseDetails, Horse } from '../catalogs/types'
import type { DailyHorseWorkload } from '../schedule/types'
import { useRoleAccess } from '../../access'
import { usePermissions } from '../../modulePermissions'
import { useCatalogPermissions } from '../catalogs/permissions'
import { QuickBoardingActions } from '../boarding-contracts/quick'
import { HorseFeeding } from './feeding'
import { HorseBoardingExpenses } from '../stable/boarding'
import { VetJournal } from '../stable/vet'
import { useStableList } from '../stable/useStableList'
import { vetTypes, type VetEvent } from '../stable/types'
import { healthStatuses } from '../stable/vet-record-types'
import { HorseIssues } from '../schedule/HorseIssues'
import { feedingRows, sexes } from '../stalls/mapTypes'

type Upcoming = { id: string; startTime: string; endTime: string; client: { id: string; name: string; firstName: string; lastName: string } }

export function HorseLoad({ horse, workload, loading, enabled, summary = false, date }: { horse: Horse; workload?: DailyHorseWorkload; loading: boolean; enabled: boolean; summary?: boolean; date?: string }) {
  const view = workloadDisplay(horse, workload)
  const row = view.row
  const label = row ? row.status === 'OVERLOADED' ? 'Перегрузка' : row.status === 'AT_LIMIT' ? 'Лимит достигнут' : view.unavailable ? 'Недоступна' : null : null
  return <div className={summary ? 'horse-summary-load' : 'horse-catalog-load'}>
    <div className="horse-load-line"><span>{summary && date ? `Нагрузка · ${dateOnly(date)}` : 'Нагрузка на день'}</span><strong>
      {row ? `${row.currentWorkloadMinutes} / ${row.maxDailyWorkloadMinutes} мин` : loading ? 'Загрузка…' : enabled ? 'Нет данных' : 'Нет доступа'}
    </strong></div>
    {row && <Progress aria-label={`Нагрузка ${row.currentWorkloadMinutes} из ${row.maxDailyWorkloadMinutes} минут`} percent={view.percent} showInfo={false} size="small"
      strokeColor={row.status === 'OVERLOADED' || view.unavailable && horseCategory(horse) !== 'rest' ? 'var(--crm-danger)' : view.unavailable || row.status === 'AT_LIMIT' || (view.percent ?? 0) >= 90 ? 'var(--crm-warning)' : 'var(--crm-success)'} />}
    {!row && <div className="horse-load-placeholder" />}
    {summary && <span className="horse-load-caption">{label ?? (view.remaining !== undefined ? <span title="Остаток лимита не гарантирует возможность записи">До лимита {view.remaining} мин<span className="horse-load-disclaimer"> · не гарантия записи</span></span> : `Лимит ${view.limit ?? '—'} мин/день`)}</span>}
  </div>
}
export function HorseProfileBody({ horse, ready, date, workload, loading, enabled, revision }: {
  horse: HorseDetails; ready: boolean; date: string; workload?: DailyHorseWorkload; loading: boolean; enabled: boolean; revision: number
}) {
  const [tab, setTab] = useState('overview')
  const [feedingVisited, setFeedingVisited] = useState(false)
  const changeTab = (next: string) => { if (next === 'feeding') setFeedingVisited(true); setTab(next) }
  const { canManage } = useCatalogPermissions('horses')
  const { permissions } = useRoleAccess()
  const modules = usePermissions()
  const canSchedule = enabled && !horse.deletedAt && isUuid(horse.id)
  const { query: upcoming } = useCustom<Upcoming[], HttpError>({
    url: `${API_URL}/bookings/horse-issues`, method: 'get', errorNotification: false,
    config: { query: { horseId: horse.id, _start: 0, _end: 2 } },
    queryOptions: { enabled: canSchedule && isUuid(horse.id) && tab === 'overview', retry: false, staleTime: 0 }
  })
  const { refetch: refreshUpcoming } = upcoming
  useEffect(() => {
    if (canSchedule && tab === 'overview' && revision > 0) void refreshUpcoming()
  }, [revision, canSchedule, tab, refreshUpcoming])
  const upcomingRows = canSchedule && !upcoming.error && Array.isArray(upcoming.data?.data) ? upcoming.data.data : []
  const next = upcomingRows[0]
  const bookingFor = (id: string) => horse.bookings.find(booking => booking.id === id)
  const nextBooking = next ? bookingFor(next.id) : undefined
  const nextService = nextBooking?.lesson.service?.title || nextBooking?.lesson.service?.name
  const vet = useStableList<VetEvent>(`vet/events?horseId=${encodeURIComponent(horse.id)}&status=scheduled&limit=1&offset=0`, { enabled: permissions.healthRead && tab === 'overview', horseIdRequired: true })
  const { refresh: refreshVet } = vet
  useEffect(() => { if (permissions.healthRead && tab === 'overview' && revision > 0) refreshVet() }, [permissions.healthRead, tab, revision, refreshVet])
  const vetNext = !vet.error ? vet.result?.data?.[0] : undefined
  const { rows, rest } = feedingRows(horse.feedingNotes ?? null)
  const card = (title: string, icon: Parameters<typeof ClubIcon>[0]['name'], children: ReactNode, link?: { label: string; tab: string }) =>
    <div className={`horse-overview-card horse-overview-card--${icon}`}>{link && <Button className="horse-profile-more" type="link" onClick={() => changeTab(link.tab)}>{link.label} ›</Button>}
      <ProfileSection title={title} icon={icon}>{children}</ProfileSection></div>
  const ownerName = horse.ownerType === 'club' ? 'Клуб' : horse.owner
    ? isUuid(horse.owner.id) ? <Link to={`/clients?clientId=${horse.owner.id}`}>{personName(horse.owner)}</Link> : personName(horse.owner) : 'Не указан'
  const stall = horse.stall
  const owner = <ProfileFields items={[
    { label: 'Владелец', value: ownerName },
    { label: 'Текущий денник и корпус', value: permissions.boardingAccess && stall ? <Link to={`/stable?stallId=${stall.id}`}>{stall.building?.name || 'Корпус не указан'} · Денник {stall.number || stall.name}</Link> : 'Не назначен' },
    ...(permissions.boardingAccess ? [
      { label: 'Статус постоя', value: horse.currentBoardingContract ? horse.currentBoardingContract.status === 'ACTIVE' ? 'Активен' : 'Приостановлен' : 'Нет действующего договора' },
      ...(horse.currentBoardingContract?.client ? [{ label: 'Стоимость постоя', value: `${money(horse.currentBoardingContract.monthlyRate)} / мес.` }] : [])
    ] : []),
  ]} />
  const info = <ProfileFields items={[
    { label: 'Тип животного', value: <Tag className="crm-tag">{horseAnimalTypeLabels[horse.animalType ?? 'HORSE']}</Tag> },
    { label: 'Пол', value: horse.sex ? sexes[horse.sex] : 'Не указан' },
    { label: 'Порода', value: horse.breed || 'Не указана' },
    { label: 'Масть', value: horse.coat || 'Не указана' },
    { label: 'Год рождения', value: horse.birthYear || 'Не указан' },
    { label: 'Уровень всадника', value: horse.riderLevel || 'Не указан' },
    { label: 'Тип принадлежности', value: horse.ownerType === 'private' ? 'Частная' : horse.ownerType === 'club' ? 'Клубная' : 'Не указано' },
  ]} />
  const overview = <>
    <div className="horse-profile-overview">
      <div className="horse-profile-stack">
        {card('Основная информация', 'horse', info)}
        {card('Доступность для занятий', 'riding', <Space wrap size={[5, 5]}>
          {horseServiceSettings.map(setting => <Tag key={setting.key} className={`crm-tag${horse[setting.key] === false ? '' : ' crm-tag--success'}`}>
            {horse[setting.key] === false ? '— ' : ''}{setting.title}
          </Tag>)}
          {horseServiceSettings.every(setting => horse[setting.key] === false) && <span>Все направления отключены</span>}
        </Space>)}
        {card('Режим кормления', 'tasks', <><ProfileFields items={rows.slice(0, 3).map(row => ({ label: row.label, value: row.value.trim() || '—' }))} />
          {(rest.trim() || rows[3].value.trim()) && <Typography.Text type="secondary">Есть дополнительные примечания</Typography.Text>}</>, {label: 'Кормление', tab: 'feeding'})}
      </div>
      <div className="horse-profile-stack">
        {card('Владелец и размещение', 'stable', owner, permissions.boardingAccess ? {label: 'Постой', tab: 'boarding'} : undefined)}
        {permissions.healthRead && card('Здоровье и ковка', 'veterinary', <ProfileFields items={[
          {label: 'Состояние', value: horse.healthStatus ? <Tag className={`crm-tag crm-tag--${horse.healthStatus === 'HEALTHY' ? 'success' : 'danger'}`}>{healthStatuses[horse.healthStatus]}</Tag> : 'Не указано'},
          ...(horse.quarantineUntil ? [{label: 'Карантин до', value: dateOnly(horse.quarantineUntil)}] : []),
          {label: 'Следующее назначение', value: vet.loading ? 'Загрузка…' : vet.error ? 'Не удалось загрузить' : vetNext ? `${vetNext.title || vetTypes[vetNext.type]} · ${dateOnly(vetNext.eventDate)}` : vet.result ? 'Нет назначений' : 'Нет данных о назначениях'}
        ]} />, {label: 'Ветжурнал', tab: 'vet'})}
        {canSchedule && card('Предстоящие занятия', 'calendar', upcoming.isFetching ? <Typography.Text type="secondary">Загрузка…</Typography.Text> : upcoming.error ? <Alert type="warning" message="Не удалось загрузить занятия" action={<Button size="small" onClick={() => void refreshUpcoming()}>Повторить</Button>} /> :
          upcomingRows.length ? <List size="small" dataSource={upcomingRows} rowKey="id" renderItem={record => { const booking = bookingFor(record.id); return <List.Item><div className="horse-upcoming-row"><span>{dateTime(record.startTime)}</span><div><strong>{booking?.lesson.service?.title || booking?.lesson.service?.name || personName(record.client)}</strong>{booking && <small className="horse-upcoming-meta">{personName(record.client)}{booking.lesson.trainer?.name ? ` · ${booking.lesson.trainer.name}` : ''}</small>}</div><Tag className="crm-tag crm-tag--accent">Запланировано</Tag></div></List.Item> }} /> :
          <Typography.Text type="secondary">Предстоящих занятий нет</Typography.Text>, {label: 'Все занятия', tab: 'lessons'})}
        {horse.deletedAt && card('Последние занятия', 'calendar', <Typography.Text type="secondary">История сохранена. Откройте вкладку «Занятия».</Typography.Text>, {label: 'Все занятия', tab: 'lessons'})}
      </div>
    </div>
  </>
  return <div className="horse-profile-body">
    {horse.deletedAt && <Alert type="info" showIcon message="Лошадь в архиве" description="История занятий, постоя и ветеринарные записи сохранены. Назначение на занятия недоступно." />}
    {!horse.deletedAt && <div className="horse-profile-summary">
      <div><HorseLoad horse={horse} workload={workload} loading={loading} enabled={enabled} summary date={date} /></div>
      <div><small>Мин. отдых</small><strong>{horse.requiredRestMinutes ?? horse.minRestMinutes ?? '—'} мин</strong><small>Между занятиями</small></div>
      {canSchedule && <div><small>Следующее занятие</small><strong className="horse-next-time">{upcoming.isFetching ? 'Загрузка…' : upcoming.error ? 'Нет данных' : next ? dateTime(next.startTime) : 'Нет занятий'}</strong>{next && <small className="horse-next-meta">{nextService || personName(next.client)}</small>}</div>}
    </div>}
    <HorseProfileTabs activeKey={tab} onChange={changeTab} items={[
      {key: 'overview', label: 'Обзор', children: overview},
      {key: 'lessons', label: 'Занятия', children: <Space direction="vertical" style={{width: '100%'}}>
        {canSchedule && <ProfileSection title="Предстоящие занятия и расписание" icon="calendar"><HorseIssues key={horse.id} horseId={horse.id} revision={revision} readOnly={!modules.canWrite('SCHEDULE')} /></ProfileSection>}
        <ProfileSection title="Последние занятия" icon="calendar">
          {horse.bookings.length ? <List dataSource={horse.bookings} renderItem={booking => <List.Item><Space wrap>
            <span>{dateTime(booking.lesson.startTime)}</span><strong>{booking.lesson.service.title || booking.lesson.service.name}</strong>
            <span>{personName(booking.client)}</span><Tag>{booking.attendanceStatus}</Tag></Space></List.Item>} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Занятий нет" />}
        </ProfileSection>
      </Space>},
      ...(permissions.healthRead ? [{key: 'vet', label: 'Здоровье и ковка', children: <VetJournal key={horse.id} horseId={horse.id} />}] : []),
      ...(permissions.boardingAccess ? [{key: 'boarding', label: 'Постой и расходы', children: <Space direction="vertical" style={{width:'100%'}}>
        <ProfileSection title="Постой" icon="stable">
          {!horse.deletedAt && <QuickBoardingActions key={horse.id} context={{ kind: 'HORSE', id: horse.id, name: horse.name, ownerClientId: horse.owner?.id ?? horse.currentBoardingContract?.client?.id }} contracts={horse.boardingContracts} currentContract={horse.currentBoardingContract} disabled={!ready} />}
          {horse.boardingContracts.length ? <List dataSource={horse.boardingContracts} renderItem={contract => <List.Item><Space wrap><Tag color={contract.status === 'ACTIVE' ? 'green' : 'default'}>{contract.status}</Tag>
            <span>{contract.client ? personName(contract.client) : 'Лошадь клуба'}</span><span>Денник: {contract.stall?.name || contract.stall?.number || 'не назначен'}</span>{contract.client && <span>{money(contract.monthlyRate)} / мес.</span>}</Space></List.Item>} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Постоя нет" />}
        </ProfileSection>
        {canManage && <HorseBoardingExpenses horseId={horse.id} privateBoarding={Boolean(horse.currentBoardingContract?.client)} />}
      </Space>}] : []),
      {key: 'feeding', keepMounted: feedingVisited, label: 'Кормление', children: <ProfileSection title="Кормление" icon="tasks"><HorseFeeding key={horse.id} horse={horse} disabled={!ready || !!horse.deletedAt} /></ProfileSection>},
    ]} />
  </div>
}
