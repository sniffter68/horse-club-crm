import { HistoryOutlined } from '@ant-design/icons'
import { DateTime } from 'luxon'
import { ProfileHeader, ProfileSection, ProfileFields } from '../cards/ProfileDetails'
import { SharedMembershipAccess, type SharedMember } from '../memberships/SharedMembershipAccess'
import { MembershipRefundModal } from '../memberships/MembershipRefundModal'
import { deferredBalance } from '../memberships/deferredBalance'
import { ArchiveAction } from './ArchiveAction'
import { ClientForm } from './form'
import { CatalogEditAction } from '../catalogs/EditDrawer'
import { useId, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ClientColumnSettings } from './columnSettings'
import { useClientColumns } from './useClientColumns'
import type { TableColumnsType } from 'antd'
import { TelegramProfileLink } from '../../components/TelegramProfileLink'
import { VkProfileLink } from '../../components/VkProfileLink'
import { useInvalidate, useOne, type HttpError } from '@refinedev/core'
import { Alert, App, Avatar, Button, Descriptions, Empty, List, Modal, Popover, Progress, Skeleton, Space, Tag, Typography } from 'antd'
import { OneTimeBadge } from '../../components/ClientSelectWithCreate'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { isUuid } from '../../uuid'
import { CatalogList } from '../catalogs/shared'
import { money } from '../catalogs/format'
import type { Client, RelationBooking, RelationPayment } from '../catalogs/types'
import { dateOnly, dateTime } from '../cards/format'
import { useCatalogPermissions } from '../catalogs/permissions'
import { ClientLedger, MembershipBalance, MembershipVisibility, type ActiveMembership } from './membership'
import { disciplines } from '../schedule/triad'
import './client-card-v2.css'

type ClientRow = Client & { membership: ActiveMembership | null }

type ClientMembership = {
  type?: string; remainingUnits?: string | number; initialUnits?: string | number; validFrom?: string; validTo?: string;
  operations?: Array<{ id: string; type: 'DEBIT' | 'REFUND'; amount: number; reason: string; createdAt: string;
    lesson: { id: string; startTime: string; trainer: { name: string }; service: { title?: string; name?: string } } | null }>
  transactions?: Array<{ id: string; transactionType: string; amount: string | number; description?: string | null; createdAt: string;
    booking: { startTime: string; serviceType?: string | null; trainer: { name: string } } | null }>
  totalPrice?: string | number; pricePerLesson?: string | number; recognizedRevenue?: string | number;
  ownerClientId?: string | null; isShared?: boolean; ownerName?: string; members?: SharedMember[]
  deletedAt?: string | null; cancelledAt?: string | null; title?: string
  id: string
  totalLessons: number
  remainedLessons: number
  validUntil: string
  createdAt: string
  isActive: boolean
  pricingPlan: { id: string; name: string } | null
  payments: RelationPayment[]
}

type ClientDetails = Client & {
  memberships: ClientMembership[]
  boardingContracts: Array<{ id: string; status: string; startsAt: string; endsAt: string | null; monthlyRate: string | number;
    horse: { id: string; name: string }; stall: { id: string; number?: string | null; name: string | null } | null; payments: RelationPayment[] }>
  bookings: Array<RelationBooking & { horse: { id: string; name: string } | null }>
  payments: Array<RelationPayment & { bookingId: string | null; boardingContractId: string | null; membershipId: string | null }>
}

const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(part => part.charAt(0).toUpperCase()).join('') || '—'

const dateFormatter = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'Europe/Moscow' })

function ClientNotes({ value }: { value: string | null }) {
  const [open, setOpen] = useState(false)
  if (!value) return <>—</>
  return <Popover trigger="click" open={open} onOpenChange={setOpen} title="Заметки" content={<div className="client-notes-popover">{value}</div>}>
    <Button type="link" className="client-notes" aria-label="Показать заметки" aria-expanded={open} onClick={() => setOpen(!open)}>{value}</Button>
  </Popover>
}

function ConvertClient({ client }: { client: Client }) {
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const invalidate = useInvalidate()
  const { message } = App.useApp()
  return <Space direction="vertical"><Button disabled={busy} size="small" loading={busy} onClick={async () => {
    if (pending.current) return
    if (!isUuid(client.id)) { setError('Некорректный идентификатор клиента. Обновите список.'); return }
    pending.current = true; setBusy(true); setError(undefined)
    try {
      await httpClient.patch(`${API_URL}/clients/${client.id}/convert-to-regular`)
      await invalidate({ resource: 'clients', invalidates: ['all'] })
      void message.success('Клиент стал постоянным')
    } catch (cause) { setError(toHttpError(cause).message) }
    finally { pending.current = false; setBusy(false) }
  }}>Сделать постоянным</Button>{error && <Alert type="error" role="alert" message={error} />}</Space>
}

export function ClientList() {
  const columnSettings = useClientColumns()
  const [now] = useState(() => Date.now())
  const { canManage } = useCatalogPermissions()
  const [ledgerClient, setLedgerClient] = useState<Client>()
  const [searchParams, setSearchParams] = useSearchParams()
  const clientId = searchParams.get('clientId')
  const selectedClientId = clientId && isUuid(clientId) ? clientId : undefined
  function setSelectedClientId(id?: string) {
    setSearchParams(previous => {
      const next = new URLSearchParams(previous)
      if (id && isUuid(id)) next.set('clientId', id)
      else next.delete('clientId')
      return next
    })
  }
  const { result: client, query } = useOne<ClientDetails, HttpError>({
    resource: 'clients',
    id: selectedClientId,
    queryOptions: { enabled: isUuid(selectedClientId || ''), retry: false },
  })

  const columns: TableColumnsType<ClientRow> = [
    {
      key: 'name',
      title: 'Клиент',
      width: 220, fixed: 'left', align: 'left',
      sorter: true,
      render: (_: unknown, row) => <div className="client-identity-cell"><Avatar className="client-initials" size={32}>{initials([row.firstName, row.lastName].filter(Boolean).join(' ') || row.name || '')}</Avatar><Button className="client-name" type="link" style={{ padding: 0 }} onClick={() => setSelectedClientId(row.id)}>
        {[row.firstName, row.lastName].filter(Boolean).join(' ') || row.name || 'Без имени'}
      </Button></div>,
    },
    { key: 'phone', dataIndex: 'phone', title: 'Телефон', width: 150, fixed: 'left', align: 'left', sorter: true, render: (value: string | null) => <span className="data-mono">{value || '—'}</span> },
    { key: 'clientType', title: 'Тип', width: 120, align: 'center', render: (_: unknown, row) => row.deletedAt ? <Tag>В архиве</Tag> : row.clientType === 'ONE_TIME' ? <OneTimeBadge /> : 'Постоянный' },
    { key: 'vk', title: 'VK', hidden: !canManage, width: 180, align: 'left', render: (_: unknown, row) => <VkProfileLink id={row.id} name={row.name || row.firstName} kind="CLIENT" vkId={row.vkId} vkUserId={row.vkUserId} /> },
    { key: 'membership', title: 'Абонемент', hidden: !canManage, width: 260, align: 'right', render: (_: unknown, row) => row.deletedAt ? <Tag>В архиве</Tag> : <MembershipBalance compact membership={row.membership} clientId={row.id} /> },
    { key: 'roles', title: 'Роли', width: 160, align: 'center', render: (_: unknown, row) => <Space wrap size={4} className="client-roles">{row.isRider && <Tag className="crm-tag crm-tag--accent">Всадник</Tag>}{row.isPayer && <Tag className="crm-tag crm-tag--success">Плательщик</Tag>}</Space> },
    { key: 'preferences', dataIndex: 'preferences', title: 'Заметки', width: 180, align: 'left', render: (value: string | null) => <ClientNotes value={value} /> },
    { key: 'createdAt', dataIndex: 'createdAt', title: 'Дата создания', width: 150, align: 'left', sorter: true, render: (value: string) => dateFormatter.format(new Date(value)) },
  ]
  const visibleColumns = [
    ...columns.filter(column => column.key === 'name' || column.key === 'phone'),
    ...columnSettings.columns.filter(preference => preference.visible).flatMap(preference =>
      columns.filter(column => column.key === preference.key && !column.hidden)),
  ]

  return <>
    <CatalogList<ClientRow> resource="clients" onSearchSelect={setSelectedClientId} title="Клиенты" layout="clients"
      extraActions={row => <><ArchiveAction resource="clients" id={row.id} archived={Boolean(row.deletedAt)} /><Button size="small" onClick={() => setLedgerClient(row)}>История баланса</Button>{!row.deletedAt && row.clientType === 'ONE_TIME' && <ConvertClient client={row} />}</>} columns={visibleColumns} toolbar={<ClientColumnSettings settings={columnSettings} canManage={canManage} />} />
    <Modal title={client && !query.isLoading ? <ProfileHeader title="Карточка клиента"
      name={[client.firstName, client.lastName].filter(Boolean).join(' ') || client.name || 'Без имени'}
      avatar={<Avatar className="client-initials" size={52}>{initials([client.firstName, client.lastName].filter(Boolean).join(' ') || client.name || '')}</Avatar>}
      badges={<>{client.isRider && <Tag className="crm-tag crm-tag--accent">Всадник</Tag>}{client.isPayer && <Tag className="crm-tag crm-tag--success">Плательщик</Tag>}{client.deletedAt ? <Tag>В архиве</Tag> : client.clientType === 'ONE_TIME' ? <OneTimeBadge /> : <Tag className="crm-tag crm-tag--success">Постоянный</Tag>}</>}
      actions={<>
        <CatalogEditAction resource="clients" id={client.id}><ClientForm action="edit" /></CatalogEditAction>
        {canManage && <Button icon={<HistoryOutlined aria-hidden />} onClick={() => setLedgerClient(client)}>История баланса</Button>}
        {canManage && <Popover trigger="click" placement="bottomRight" getPopupContainer={trigger => trigger.parentElement!}
          content={<ArchiveAction resource="clients" id={client.id} archived={Boolean(client.deletedAt)} cardAction onChanged={() => setSelectedClientId(undefined)} />}>
          <Button>Ещё ···</Button></Popover>}
      </>} /> : 'Карточка клиента'} open={Boolean(selectedClientId)} footer={<Button onClick={() => setSelectedClientId(undefined)}>Закрыть</Button>} centered width={1076} className="profile-modal client-card-v2" aria-label="Карточка клиента"
      destroyOnHidden onCancel={() => setSelectedClientId(undefined)}>
      {query.isLoading && <Skeleton active />}
      {query.error && <Alert type="error" showIcon message="Не удалось загрузить карточку клиента" description={query.error.message}
        action={<Button onClick={() => void query.refetch()}>Повторить</Button>} />}
      {client && !query.isLoading && <ClientCardBody key={client.id} client={client} canManage={canManage} now={now}
        onChanged={() => void query.refetch()} />}
    </Modal>
    <Modal title={`История баланса${ledgerClient ? ` · ${[ledgerClient.firstName, ledgerClient.lastName].filter(Boolean).join(' ') || ledgerClient.name}` : ''}`}
      open={Boolean(ledgerClient) && canManage} onCancel={() => setLedgerClient(undefined)} footer={null} width={900} destroyOnHidden>
      {ledgerClient && canManage && <ClientLedger key={ledgerClient.id} clientId={ledgerClient.id} />}
    </Modal>
  </>
}

function ClientCardBody({ client, canManage, now, onChanged }: { client: ClientDetails; canManage: boolean; now: number; onChanged: () => void }) {
  const [tab, setTab] = useState('overview')
  const active = client.memberships.filter(item => item.isActive)
    .sort((a, b) => a.validUntil.localeCompare(b.validUntil) || a.id.localeCompare(b.id))[0]
  const deposit = active?.type === 'deposit'
  const remaining = active ? Number(deposit ? active.remainingUnits : active.remainedLessons) : 0
  const total = active ? Number(deposit ? active.initialUnits : active.totalLessons) : 0
  const expiring = active && new Date(active.validUntil).getTime() - now <= 7 * 86_400_000
  const canIssue = canManage && !client.deletedAt
  const bookings = [...client.bookings].sort((a, b) => b.lesson.startTime.localeCompare(a.lesson.startTime))
  const payments = [...client.payments].sort((a, b) => (b.paidAt || b.createdAt).localeCompare(a.paidAt || a.createdAt))
  const renderBookings = (preview = false) => <div className="client-card-list">
    {preview && bookings.length > 0 && <Button className="client-card-more" type="link" onClick={() => setTab('lessons')}>Все занятия ›</Button>}
    <ProfileSection title="Последние занятия" icon="calendar">
      {bookings.length === 0 ? <Typography.Text type="secondary">Занятий пока нет</Typography.Text> :
        <List dataSource={preview ? bookings.slice(0, 3) : bookings} size="small" renderItem={booking => {
          const label = booking.lesson.status === 'CANCELLED' ? 'Отменено' : booking.attendanceStatus === 'ATTENDED' ? 'Проведено' :
            booking.attendanceStatus === 'NO_SHOW' || booking.lesson.status === 'NO_SHOW' ? 'Неявка' : booking.lesson.status === 'COMPLETED' ? 'Завершено' : 'Запланировано'
          return <List.Item><div className="client-card-history-row">
            <time>{dateTime(booking.lesson.startTime)}</time>
            <div className="client-card-history-main"><strong>{booking.lesson.service.title || booking.lesson.service.name}</strong>
              <small>{booking.horse?.name || 'Без лошади'}{booking.membership && ' · По абонементу'}</small>
              {!preview && <small>{booking.lesson.trainer?.name || 'Тренер не указан'}</small>}</div>
            <Tag className={`crm-tag crm-tag--${label === 'Проведено' ? 'success' : label === 'Отменено' || label === 'Неявка' ? 'danger' : 'accent'}`}>{label}</Tag>
          </div></List.Item>
        }} />}
    </ProfileSection>
  </div>
  const renderPayments = (preview = false) => <div className="client-card-list">
    {preview && payments.length > 0 && <Button className="client-card-more" type="link" onClick={() => setTab('payments')}>Все оплаты ›</Button>}
    <ProfileSection title="Начисления и оплаты" icon="payments">
      {payments.length === 0 ? <Typography.Text type="secondary">Начислений пока нет</Typography.Text> :
        <List dataSource={preview ? payments.slice(0, 3) : payments} size="small" renderItem={payment => <List.Item>
          <div className="client-card-history-row">
            <time>{dateTime(payment.paidAt || payment.createdAt)}</time>
            <div className="client-card-history-main"><strong>{payment.description || 'Начисление'}</strong>
              <small className={payment.status === 'PAID' ? 'client-card-paid' : ''}>{({ PAID: 'Оплачено', PENDING: 'Ожидает оплаты', REFUNDED: 'Возврат', CANCELLED: 'Отменено' })[payment.status] || payment.status}</small></div>
            <strong className="client-card-money">{money(payment.amount)}</strong>
          </div>
        </List.Item>} />}
    </ProfileSection>
  </div>
  return <div className="client-card-body">
    {canIssue && <section className={`client-card-membership-band${active ? ' client-card-membership-band--active' : ''}`} aria-label="Активный абонемент">
      <div className="client-card-membership-title">
        <small>{active ? 'Активный абонемент' : 'Абонемент'}</small>
        <strong>{active ? active.title || active.pricingPlan?.name || 'Индивидуальный абонемент' : 'Нет активного абонемента'}</strong>
        {active && <small>Действует до {dateOnly(active.validUntil)}{active.isShared && ` · Владелец: ${active.ownerName || 'Не указан'}`}</small>}
      </div>
      {active && <><div className="client-card-membership-remaining"><small>Осталось</small>
        <strong>{deposit ? money(active.remainingUnits) : `${active.remainedLessons} / ${active.totalLessons} занятий`}</strong>
        {!deposit && total > 0 && Number.isFinite(remaining) && <Progress percent={Math.max(0, Math.min(100, Math.round(remaining / total * 100)))} showInfo={false} strokeColor="var(--crm-success)" size="small" />}
      </div><Tag className={`crm-tag crm-tag--${expiring ? 'warning' : 'success'}`}>{expiring ? 'Истекает' : 'Активен'}</Tag></>}
      <div className="client-card-membership-actions">
        {client.clientType === 'ONE_TIME' && <ConvertClient client={client} />}
        <Link className="client-card-issue" to={`/memberships/new?clientId=${encodeURIComponent(client.id)}`}>+ Выдать абонемент</Link>
      </div>
    </section>}
    <ClientCardTabs activeKey={tab} onChange={setTab} items={[
      { key: 'overview', label: 'Обзор', children: <>
        <div className="client-card-overview">
          <div className="client-card-contacts"><ProfileSection title="Контакты и соцсети" icon="clients"><ProfileFields items={[
          { label: 'Телефон', value: client.phone ? <a className="data-mono" href={`tel:${client.phone}`}>{client.phone}</a> : 'Не указан' },
          { label: 'Email', value: client.email ? <a href={`mailto:${client.email}`}>{client.email}</a> : 'Не указан' },
          { label: 'Telegram', value: <TelegramProfileLink id={client.id} name={client.name || client.firstName} kind="client" telegramUserId={client.telegramUserId} telegramUsername={client.telegramUsername} readOnly={!canManage || Boolean(client.deletedAt)} /> },
          { label: 'VK', value: <VkProfileLink id={client.id} name={client.name || client.firstName} kind="CLIENT" vkId={client.vkId} vkUserId={client.vkUserId} readOnly={!canManage} /> },
          { label: 'Дата рождения', value: client.birthDate ? dateOnly(client.birthDate) : 'Не указана' },
          { label: 'Возраст', value: client.birthDate ? (() => {
            const years = Math.floor(DateTime.fromMillis(now, { zone: 'Europe/Moscow' }).diff(DateTime.fromISO(client.birthDate, { zone: 'Europe/Moscow' }), 'years').years)
            return Number.isFinite(years) && years >= 0 ? `${years} ${new Intl.PluralRules('ru').select(years) === 'one' ? 'год' : new Intl.PluralRules('ru').select(years) === 'few' ? 'года' : 'лет'}` : '—'
          })() : 'Не указан' },
        ]} /></ProfileSection></div>
          <div className="client-card-side"><ProfileSection title="Обучение и предпочтения" icon="riding"><ProfileFields items={[
          { label: 'Тренер по умолчанию', value: client.preferredTrainer?.name || 'Не назначен' },
          { label: 'Лошадь по умолчанию', value: client.preferredHorse?.name || 'Не назначена' },
          { label: 'Уровень опыта', value: client.riderLevel || 'Не указан' },
        ]} /></ProfileSection><details className="client-card-notes profile-section"><summary><span>Заметки и особенности</span><small className="client-card-note-hint">{client.medicalNotes ? 'Есть медицинские заметки' : client.preferences ? 'Есть комментарии' : 'Нет заметок'}</small></summary><ProfileFields items={[
          ...(client.medicalNotes !== undefined ? [{ label: 'Медицинские противопоказания и заметки', value: client.medicalNotes || 'Не указаны' }] : []),
          { label: 'Общие комментарии', value: client.preferences || 'Нет комментариев' },
        ]} /></details></div>
          {renderBookings(true)}
          {renderPayments(true)}
        </div>
        <button type="button" className="client-card-boarding-shortcut" onClick={() => setTab('boarding')}>Постой: {client.boardingContracts.length ? `договоров — ${client.boardingContracts.length}` : 'договоров нет'} <span>Подробнее ›</span></button>
      </> },
      { key: 'memberships', label: `Абонементы (${client.memberships.length})`, children: <ProfileSection title="Абонементы" icon="membership">
          <MembershipVisibility key={client.id} memberships={client.memberships}>{visible =>
            <List<ClientMembership> dataSource={visible} renderItem={membership => <List.Item>
              <div style={{ width: '100%' }}>
                <Space wrap style={{ width: '100%', justifyContent: 'space-between' }} align="start">
                  <Typography.Text strong>{membership.title || membership.pricingPlan?.name || 'Индивидуальный абонемент'}</Typography.Text>
                  <Tag color={membership.isActive ? 'green' : 'default'}>{membership.cancelledAt ? 'Аннулирован' : membership.deletedAt ? 'В архиве' : membership.isActive ? 'Активен' : 'Неактивен'}</Tag>
                </Space>
                {membership.isShared ? <Tag className="crm-tag crm-tag--accent" style={{ whiteSpace: 'normal' }}>Доступен семейный абонемент: {membership.ownerName} (ост. {membership.remainedLessons} зан.)</Tag> : <>
                  <Space wrap>
                    <MembershipRefundModal membership={membership} onChanged={() => onChanged()} />
                    <ArchiveAction resource="memberships" id={membership.id} archived={Boolean(membership.deletedAt || membership.cancelledAt)} />
                  </Space>
                  <SharedMembershipAccess membershipId={membership.id} ownerClientId={client.id} members={membership.members} active={membership.isActive} onChanged={() => onChanged()} />
                </>}
                {membership.type === 'deposit' ? <Typography.Paragraph>Остаток депозита: {money(membership.remainingUnits)}</Typography.Paragraph> : <Progress
                  percent={membership.totalLessons > 0 ? Math.round(membership.remainedLessons / membership.totalLessons * 100) : 0}
                  format={() => `${membership.remainedLessons} / ${membership.totalLessons} шт.`}
                  status={membership.isActive ? 'active' : 'normal'}
                />}
                <Typography.Text type="secondary">{membership.validFrom && `Действует с ${dateOnly(membership.validFrom)} · `}Действует до {dateFormatter.format(new Date(membership.validTo || membership.validUntil))}</Typography.Text>
                <Typography.Title level={5}>История списаний и возвратов</Typography.Title>
                <List aria-label="История занятий абонемента" size="small" pagination={{ pageSize: 5, size: 'small' }} locale={{ emptyText: 'Списаний и возвратов пока нет' }}
                  dataSource={[
                    ...(membership.operations ?? []).map(op => ({ id: op.id, createdAt: op.createdAt,
                      label: op.type === 'REFUND' ? 'Возврат' : 'Списание', amount: `${op.amount} шт.`, reason: op.reason,
                      service: op.lesson?.service.title || op.lesson?.service.name || 'Занятие удалено', trainer: op.lesson?.trainer.name,
                      startTime: op.lesson?.startTime })),
                    ...(membership.transactions ?? []).map(op => ({ id: op.id, createdAt: op.createdAt,
                      label: op.transactionType === 'refund' ? 'Возврат' : 'Списание', amount: membership.type === 'deposit' ? money(Math.abs(Number(op.amount))) : `${Math.abs(Number(op.amount))} шт.`,
                      reason: op.description, service: disciplines[op.booking?.serviceType as keyof typeof disciplines] || 'Тренировка', trainer: op.booking?.trainer.name,
                      startTime: op.booking?.startTime })),
                  ].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))}
                  renderItem={op => <List.Item><Space direction="vertical" size={0}>
                    <Space wrap><Tag className={`crm-tag crm-tag--${op.label === 'Возврат' ? 'success' : 'accent'}`}>{op.label} · {op.amount}</Tag>
                      <span>{dateTime(op.createdAt)} (Москва)</span><strong>{op.service}</strong><span>{op.trainer || 'Тренер не указан'}</span></Space>
                    <Typography.Text type="secondary">{op.reason}{op.startTime && ` · Занятие ${dateTime(op.startTime)}`}</Typography.Text>
                  </Space></List.Item>} />
                <Descriptions size="small" column={1} items={[
                  { key: 'price', label: 'Стоимость 1 занятия', children: money(membership.pricePerLesson) },
                  { key: 'earned', label: 'Отзанимался на сумму', children: money(membership.recognizedRevenue) },
                  { key: 'carry', label: 'Переходит на следующий месяц', children: money(deferredBalance(membership)) },
                ]} />
              </div>
            </List.Item>} />}</MembershipVisibility>
        </ProfileSection> },
      { key: 'lessons', label: `Занятия (${client.bookings.length})`, children: renderBookings() },
      { key: 'payments', label: `Оплаты (${client.payments.length})`, children: renderPayments() },
      { key: 'boarding', label: `Постой (${client.boardingContracts.length})`, children: <ProfileSection title="Постой" icon="stable">
          {client.boardingContracts.length === 0 ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Договоров постоя нет" /> :
            <List dataSource={client.boardingContracts} renderItem={contract => <List.Item>
              <Space wrap><Tag color={contract.status === 'ACTIVE' ? 'green' : 'default'}>{contract.status}</Tag>
                <strong>{contract.horse.name}</strong><span>Денник: {contract.stall?.name || contract.stall?.number || 'не назначен'}</span>
                <span>{money(contract.monthlyRate)} / мес.</span><span>с {dateOnly(contract.startsAt)}</span></Space>
            </List.Item>} />}
        </ProfileSection> },
    ]} />
  </div>
}

function ClientCardTabs({ activeKey, onChange, items }: { activeKey: string; onChange: (key: string) => void; items: Array<{ key: string; label: string; children: ReactNode }> }) {
  const id = useId()
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  return <div className="client-card-tabs">
    <div role="tablist" aria-label="Разделы карточки" className="client-card-tabbar">
      {items.map((item, index) => <button key={item.key} ref={node => { refs.current[index] = node }}
        type="button" role="tab" id={id + '-' + item.key} aria-controls={id + '-panel-' + item.key}
        aria-selected={item.key === activeKey} tabIndex={item.key === activeKey ? 0 : -1}
        onClick={() => onChange(item.key)} onKeyDown={event => {
          const next = event.key === 'ArrowRight' ? (index + 1) % items.length :
            event.key === 'ArrowLeft' ? (index + items.length - 1) % items.length :
            event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : -1
          if (next < 0) return
          event.preventDefault(); onChange(items[next].key); refs.current[next]?.focus()
        }}>{item.label}</button>)}
    </div>
    {items.map(item => <section key={item.key} id={id + '-panel-' + item.key} role="tabpanel"
      aria-labelledby={id + '-' + item.key} hidden={item.key !== activeKey}>
      {item.key === activeKey ? item.children : null}
    </section>)}
  </div>
}
