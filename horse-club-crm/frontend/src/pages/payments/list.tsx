import { ClubIcon } from '../../components/ClubIcon'
import { ProfileHeader, ProfileSection } from '../cards/ProfileDetails'
import { ClubHeading } from '../../components/ClubHeading'
import { currency } from '../cash-desk/shared'
import { LiveSearch } from '../../components/LiveSearch'
import { PeriodClosingButton } from '../cash-desk/PeriodClosingModal'
import { CashDeskPaymentModal } from '../cash-desk/CashDeskPaymentModal'
import { recordSuggestion } from '../../components/searchText'
import { usePermissions } from '../../modulePermissions'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { usePermissions as useRole, type HttpError } from '@refinedev/core'
import { isAdministrativeRole } from '../../administrativeRole'
import { List, useTable } from '@refinedev/antd'
import { Alert, Avatar, Button, Descriptions, Form, Result, Space, Spin, Tag, Tabs } from 'antd'
import { isUuid } from '../../uuid'
import { money } from '../catalogs/format'
import { dateTime, personName } from '../cards/format'
import { CardLink, DetailsModal } from '../cards/shared'
import type { Payment, PaymentStatus } from './types'
import { ResponsiveTable } from '../../components/ResponsiveTable'
import { PaymentEditDrawer } from './PaymentEditDrawer'
import { paymentMethods } from './methods'
import { BoardingCash } from '../cash-desk/BoardingCash'
import { useFinancialPeriods } from '../../financialPeriods'

const statuses: Record<PaymentStatus, string> = { PENDING: 'Не оплачено', PAID: 'Оплачено', REFUNDED: 'Возвращено', CANCELLED: 'Отменено' }
const colors: Record<PaymentStatus, string> = { PENDING: 'warning', PAID: 'success', REFUNDED: 'accent', CANCELLED: 'danger' }
function PaymentBadge({ status }: { status: PaymentStatus }) {
  return <Tag bordered={false} className={`crm-tag crm-tag--${colors[status]}`}>{statuses[status]}</Tag>
}

function source(payment: Payment): string {
  if (payment.boardingContract) return `Постой: ${payment.boardingContract.horse.name}`
  if (payment.booking) return `Занятие: ${payment.booking.lesson?.service.title || payment.booking.lesson?.service.name || 'Тренировка'}`
  if (payment.membership) return `Абонемент: ${payment.membership.pricingPlan?.name || 'индивидуальный'}`
  return 'Ручная запись'
}

export function DebtPage() {
  const { data: role, isLoading } = useRole({})
  if (isLoading) return <Spin aria-label="Проверка доступа" />
  if (!isAdministrativeRole(role) && role !== 'MANAGER') return <Result status="403" title="У вашей роли нет доступа к задолженности" />
  return <PaymentList debtOnly />
}

export function PaymentList({ debtOnly = false }: { debtOnly?: boolean } = {}) {
  const financial = useFinancialPeriods()
  const [params, setParams] = useSearchParams()
  const cashboxType = ['MAIN', 'BOARDING'].includes(params.get('cashboxType') ?? '') ? params.get('cashboxType')! : ''
  const { canWrite } = usePermissions()
  const writable = canWrite('CASHBOX')

  const [selectedId, setSelectedId] = useState<string>()
  const [collecting, setCollecting] = useState<Payment>()
  const [editing, setEditing] = useState<Payment>()
  const { tableProps, searchFormProps, tableQuery, setCurrentPage } = useTable<Payment, HttpError, { q?: string }>({
    resource: 'payments', pagination: { pageSize: 20 }, sorters: { initial: [{ field: 'createdAt', order: 'desc' }] },
    filters: { permanent: [{ field: 'cashboxType', operator: 'eq', value: cashboxType || undefined }, ...(debtOnly ? [{ field: 'status', operator: 'eq' as const, value: 'PENDING' }] : [])] },
    onSearch: ({ q }) => [{ field: 'q', operator: 'contains', value: q?.trim() ?? '' }],
  })
  useEffect(() => { setCurrentPage(1) }, [cashboxType, setCurrentPage])
  const collect = (payment: Payment) => {
    if (!writable || !isUuid(payment.id)) return
    if (payment.bookingId || payment.membershipId) setCollecting(payment)
    else setEditing(payment)
  }

  return <>
    {!writable && <Alert type="info" showIcon message="Доступно только для просмотра" />}
    <List title={<ClubHeading icon={debtOnly ? 'debts' : 'payments'}>{debtOnly ? 'Задолженность' : 'Платежи'}</ClubHeading>} canCreate={false}>
      {debtOnly ? <div className="debt-list-summary"><span className="club-icon-label"><ClubIcon name="debts" width={26} height={26} />Неоплаченные начисления</span><strong aria-live="polite">{tableQuery.isFetching || tableQuery.error ? '—' : tableQuery.data?.total ?? '—'}</strong></div> : <div className="payment-journal-toolbar"><PeriodClosingButton /></div>}
      <Tabs className="payment-journal-tabs" activeKey={cashboxType} onChange={value => setParams(previous => { const next = new URLSearchParams(previous); if (value) next.set('cashboxType', value); else next.delete('cashboxType'); return next })}
        items={[{ key: '', label: 'Все' }, { key: 'MAIN', label: 'Основная касса' }, { key: 'BOARDING', label: 'Касса постоя' }]} />
      {!debtOnly && cashboxType === 'BOARDING' && <BoardingCash />}
      {!debtOnly && <Alert type="info" showIcon message="Простой внутренний учёт"
        description="Начисления создаются автоматически. Нажмите «Оплачено», когда деньги получены. Кассовые чеки и бухгалтерия ведутся отдельно."
        style={{ marginBottom: 12 }} />}
      <Form noValidate {...searchFormProps} layout="inline" className="crm-list-toolbar">
        <Form.Item name="q" style={{ width: 320, maxWidth: '100%' }}><LiveSearch loading={tableQuery.isFetching} suggestions={(tableProps.dataSource ?? []).flatMap(row => { const item = recordSuggestion(row); return item ? [item] : [] })} placeholder="Клиент, лошадь или комментарий" onSearch={() => searchFormProps.form?.submit()} /></Form.Item>
        <Button htmlType="submit">Найти</Button>
      </Form>
      {tableQuery.error && <Alert type="error" showIcon message="Не удалось загрузить оплаты" description={tableQuery.error.message} />}
      <ResponsiveTable<Payment> {...tableProps} compact className="crm-entity-table payment-journal-table" tableLayout="fixed" size="small" rowKey="id" pagination={{
        ...tableProps.pagination, showSizeChanger: true, pageSizeOptions: [20, 50, 100], showTotal: total => `Всего: ${total}`,
      }} columns={[
        { key: 'client', title: 'Клиент', render: (_: unknown, record) => <CardLink onClick={() => setSelectedId(record.id)}>{personName(record.client)}</CardLink> },
        { key: 'source', title: 'Основание', render: (_: unknown, record) => source(record) },
        { key: 'amount', dataIndex: 'amount', title: debtOnly ? 'К оплате' : 'Сумма', align: 'right', sorter: true, render: amount => <strong className="finance-amount">{money(amount)}</strong> },
        { key: 'method', title: 'Способ оплаты', render: (_: unknown, row) => <span className="club-icon-label"><ClubIcon name="payments" width={17} height={17} />{paymentMethods.find(item => item.value === row.method)?.label || 'Не указан'}</span> },
        { key: 'status', dataIndex: 'status', title: 'Оплата', sorter: true, render: (_: PaymentStatus, record) => <Space>
          <PaymentBadge status={record.status} />
          {record.status === 'PENDING' && <Button disabled={!writable} type="primary" size="small" onClick={() => collect(record)}>{debtOnly ? 'Принять оплату' : 'Оплачено'}</Button>}
        </Space> },
        { key: debtOnly ? 'createdAt' : 'paidAt', dataIndex: debtOnly ? 'createdAt' : 'paidAt', title: debtOnly ? 'Дата начисления' : 'Дата оплаты', sorter: true, render: dateTime },
        { key: 'edit', title: 'Действия', hidden: debtOnly, render: (_: unknown, row) => writable && row.status === 'PAID' && <Button size="small" title={financial.reason(row.paidAt || row.createdAt)} disabled={financial.isClosed(row.paidAt || row.createdAt)} onClick={() => setEditing(row)}>Изменить</Button> },
      ]} />
    </List>
    {collecting && <CashDeskPaymentModal variant="drawer" initialClientId={collecting.clientId} initialClientName={collecting.client?.name} initialBookingId={collecting.bookingId || undefined} initialMembershipId={collecting.membershipId || undefined}
      onClose={() => setCollecting(undefined)} onPaid={() => { void tableQuery.refetch() }} />}
    {editing && <PaymentEditDrawer payment={editing} onClose={() => setEditing(undefined)} onSaved={() => { setEditing(undefined); void tableQuery.refetch() }} />}
    <DetailsModal<Payment> resource="payments" id={selectedId} title={debtOnly ? "Карточка задолженности" : "Карточка начисления"} onClose={() => setSelectedId(undefined)}
      header={payment => <ProfileHeader title={debtOnly ? "Карточка задолженности" : "Карточка начисления"} name={personName(payment.client)}
        avatar={<Avatar shape="square" size={56} className="finance-profile-icon" icon={<ClubIcon name={debtOnly ? "debts" : "payments"} width={30} height={30} />} />}
        badges={<PaymentBadge status={payment.status} />} />}>
      {payment => <Space direction="vertical" size="middle" style={{ width: '100%' }}>
        <div className="finance-detail-summary finance-detail-summary--payment">
          <div><span className="club-icon-label"><ClubIcon name="payments" /> {debtOnly ? "К оплате" : "Сумма начисления"}</span><strong className="finance-detail-value">{money(payment.amount)}</strong></div>
          <div><span>Основание</span><strong>{source(payment)}</strong></div>
        </div>
        {debtOnly && writable && payment.status === 'PENDING' && <Button type="primary" onClick={() => { setSelectedId(undefined); collect(payment) }}>Принять оплату</Button>}
        <ProfileSection title="Детали оплаты" icon="payments"><Descriptions bordered size="small" column={{ xs: 1, sm: 2 }} items={[
        { key: 'client', label: 'Клиент', children: personName(payment.client) },
        ...(Number(payment.acquiringFee) > 0 ? [
          { key: 'fee', label: 'Комиссия эквайринга', children: currency(payment.acquiringFee) },
          { key: 'net', label: 'Зачислено на расчётный счёт', children: currency(payment.netAmount) },
        ] : []),
        { key: 'status', label: 'Статус', children: <PaymentBadge status={payment.status} /> },
        { key: 'createdAt', label: 'Начислено', children: dateTime(payment.createdAt) },
        { key: 'paidAt', label: 'Оплачено', children: dateTime(payment.paidAt) },
        { key: 'description', label: 'Комментарий', span: 'filled', children: payment.description || '—' },
      ]} /></ProfileSection></Space>}
    </DetailsModal>
  </>
}

