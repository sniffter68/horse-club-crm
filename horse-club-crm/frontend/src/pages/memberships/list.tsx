import { ClubIcon } from '../../components/ClubIcon'
import { ProfileHeader, ProfileSection } from '../cards/ProfileDetails'
import { ClubHeading } from '../../components/ClubHeading'
import { paymentMethods } from '../payments/methods'
import { LiveSearch } from '../../components/LiveSearch'
import { recordSuggestion } from '../../components/searchText'
import { SharedMembershipAccess, type SharedMember } from './SharedMembershipAccess'
import { deferredBalance } from './deferredBalance'
import { membershipServiceTitle, nextMembershipSort, sortMemberships, type SortConfig, type SortField } from './sorting'
import { TableSortButton } from '../../components/TableSortButton'
import type { ConfigurableColumn } from '../../hooks/useTableColumns'
import { ArchiveAction } from '../clients/ArchiveAction'
import { useMemo, useState } from 'react'
import { CreateButton, List as RefineList, useTable } from '@refinedev/antd'
import type { HttpError } from '@refinedev/core'
import { Avatar, Button, Descriptions, Empty, Form, List, Progress, Select, Space, Tag, Typography } from 'antd'
import { money } from '../catalogs/format'
import type { RelationLesson, RelationPayment } from '../catalogs/types'
import { dateOnly, dateTime, personName } from '../cards/format'
import { CardLink, DetailsModal } from '../cards/shared'
import { ConfigurableTable } from '../../components/ConfigurableTable'
import { usePermissions } from '../../modulePermissions'
import { useCatalogPermissions } from '../catalogs/permissions'
import { MembershipRefundModal } from './MembershipRefundModal'

type Membership = {
  members?: SharedMember[]
  deletedAt?: string | null; cancelledAt?: string | null;
  serviceTitle?: string; pricePerLesson?: string | number; totalPrice?: string | number; paymentMethod?: string;
  id: string; totalLessons: number; remainedLessons: number; validUntil: string; isActive: boolean;
  client: { id: string; name: string; firstName: string; lastName: string } | null;
  pricingPlan: { id: string; name: string; price: string | number } | null;
}
type MembershipDetails = Membership & {
  recognizedRevenue?: string | number;
  payments: RelationPayment[];
  bookings: Array<{ id: string; attended: boolean; attendanceStatus: string; horse: { id: string; name: string } | null; lesson: RelationLesson }>;
  operations: Array<{ id: string; type: string; amount: number; reason: string; createdAt: string; lesson: RelationLesson | null }>;
}

function RemainingLessons({ remaining, total, large = false }: { remaining: number; total: number; large?: boolean }) {
  const percent = total > 0 ? Math.max(0, Math.min(100, Math.round(remaining / total * 100))) : 0
  return <div className={`membership-remaining${large ? ' membership-remaining--large' : ''}`}>
    <strong>{remaining} / {total}</strong>
    <Progress percent={percent} showInfo={false} size="small" strokeColor="var(--crm-saddle)" aria-label={`Осталось ${remaining} из ${total} занятий`} />
  </div>
}

function MembershipState({ membership }: { membership: Membership }) {
  return <Tag bordered={false} className={`crm-tag crm-tag--${membership.isActive && !membership.cancelledAt && !membership.deletedAt ? 'success' : 'accent'}`}>
    {membership.cancelledAt ? 'Аннулирован' : membership.deletedAt ? 'В архиве' : membership.isActive ? 'Активен' : 'Неактивен'}
  </Tag>
}

export function MembershipList() {
  const access = usePermissions()
  const { canManage } = useCatalogPermissions()
  const canSell = canManage && !access.loading && !access.error && (!access.isEnabled('CASHBOX') || access.canWrite('CASHBOX'))
  const [selectedId, setSelectedId] = useState<string>()
  const [sortConfig, setSortConfig] = useState<SortConfig>({ field: null, order: null })
  const { tableProps, searchFormProps, tableQuery } = useTable<Membership, HttpError, { q?: string; state?: string; payment?: string }>({
    resource: 'memberships', pagination: { pageSize: 10 },
    sorters: { mode: 'off' },
    filters: { initial: [{ field: 'state', operator: 'eq', value: 'active' }] },
    onSearch: ({ q, state, payment }) => [{ field: 'q', operator: 'contains', value: q?.trim() ?? '' },
      { field: 'state', operator: 'eq', value: state }, { field: 'payment', operator: 'eq', value: payment }],
  })
  const sortedMemberships = useMemo(() => sortMemberships(tableProps.dataSource ?? [], sortConfig), [tableProps.dataSource, sortConfig])
  function sortable(field: SortField, label: string): Pick<ConfigurableColumn<Membership>, 'title' | 'label' | 'onHeaderCell'> {
    const order = sortConfig.field === field ? sortConfig.order : null
    return {
      label,
      title: <TableSortButton label={label} order={order === 'asc' ? 'ascend' : order === 'desc' ? 'descend' : null}
        onClick={() => setSortConfig(current => nextMembershipSort(current, field))} />,
      onHeaderCell: () => ({
        'aria-sort': order === 'asc' ? 'ascending' : order === 'desc' ? 'descending' : 'none',
      }),
    }
  }

  return <>
    <RefineList title={<ClubHeading icon="membership">Абонементы</ClubHeading>} headerButtons={<CreateButton disabled={!canSell}>Продать абонемент</CreateButton>}>
      <Form noValidate {...searchFormProps} initialValues={{ state: 'active' }} layout="inline" className="crm-list-toolbar membership-list-toolbar"><Form.Item name="q">
        <LiveSearch loading={tableQuery.isFetching} suggestions={(tableProps.dataSource ?? []).flatMap(row => { const item = recordSuggestion(row); return item ? [item] : [] })} placeholder="Клиент, телефон или услуга" onSearch={() => searchFormProps.form?.submit()} />
      </Form.Item>
        <Form.Item name="state"><Select aria-label="Статус абонемента" style={{ minWidth: 180 }} onChange={() => searchFormProps.form?.submit()} options={[
          { value: 'all', label: 'Все статусы' },
          { value: 'active', label: 'Активные' }, { value: 'exhausted', label: 'Закончились' }, { value: 'expired', label: 'Истёк срок' }, { value: 'archived', label: 'Отменённые / Архив' },
        ]} /></Form.Item>
        <Form.Item name="payment"><Select aria-label="Оплата абонемента" placeholder="Любая оплата" allowClear style={{ minWidth: 180 }} onChange={() => searchFormProps.form?.submit()} options={[
          { value: 'paid', label: 'Оплачен' }, { value: 'debt', label: 'Не оплачен / Долг' },
        ]} /></Form.Item>
        <Button onClick={() => { searchFormProps.form?.setFieldsValue({ q: '', state: 'active', payment: undefined }); searchFormProps.form?.submit() }}>Сбросить фильтры</Button>
      </Form>
      <div className="membership-list-info">
        <Typography.Text role="status"><ClubIcon name="membership" /> Найдено: <strong>{tableQuery.data?.total ?? '—'}</strong></Typography.Text>
        <Typography.Text type="secondary">Сортировка по текущей странице</Typography.Text>
      </div>
      <ConfigurableTable<Membership> storageKey="horse_crm_memberships_columns_v1" {...tableProps} dataSource={sortedMemberships} rowKey="id" columns={[
        { key: 'client', fixed: 'left', width: 180, ...sortable('client', 'Клиент'), render: (_: unknown, record) => <CardLink onClick={() => setSelectedId(record.id)}>{record.client ? personName(record.client) : '—'}</CardLink> },
        { key: 'plan', width: 170, ...sortable('service', 'Услуга / тариф'), render: (_: unknown, record) => <span className="club-icon-label"><ClubIcon name="membership" width={18} height={18} /><span>{membershipServiceTitle(record)}</span></span> },
        { key: 'price', align: 'right', width: 120, ...sortable('price', 'Стоимость'), render: (_: unknown, record) => <strong className="finance-amount">{money(record.totalPrice)}</strong> },
        { key: 'lessons', align: 'right', width: 120, ...sortable('lessons', 'Остаток занятий'), render: (_: unknown, record) => <RemainingLessons remaining={record.remainedLessons} total={record.totalLessons} /> },
        { key: 'validUntil', width: 110, dataIndex: 'validUntil', ...sortable('validUntil', 'Действует до'), render: dateOnly },
        { key: 'isActive', align: 'center', width: 120, dataIndex: 'isActive', ...sortable('status', 'Статус'), render: (_: unknown, record) => <MembershipState membership={record} /> },
      ]} />
    </RefineList>
    <DetailsModal<MembershipDetails> resource="memberships" id={selectedId} title="Карточка абонемента" width={960} onClose={() => setSelectedId(undefined)}
      header={membership => <ProfileHeader title="Карточка абонемента"
        name={membership.client ? personName(membership.client) : membershipServiceTitle(membership)}
        avatar={<Avatar shape="square" size={56} className="finance-profile-icon" icon={<ClubIcon name="membership" width={30} height={30} />} />}
        badges={<MembershipState membership={membership} />} />}>
      {membership => <Space direction="vertical" size="large" style={{ width: '100%' }}>
        <div className="finance-detail-summary">
          <div><span className="club-icon-label"><ClubIcon name="membership" /> Остаток занятий</span><RemainingLessons remaining={membership.remainedLessons} total={membership.totalLessons} large /></div>
          <div><span className="club-icon-label"><ClubIcon name="payments" /> Стоимость абонемента</span><strong className="finance-detail-value">{money(membership.totalPrice)}</strong></div>
          <div><span className="club-icon-label"><ClubIcon name="calendar" /> Действует до</span><strong className="finance-detail-value">{dateOnly(membership.validUntil)}</strong></div>
        </div>
        <Space wrap>
          <MembershipRefundModal membership={membership} />
          <ArchiveAction resource="memberships" id={membership.id} archived={Boolean(membership.deletedAt || membership.cancelledAt)} onChanged={() => setSelectedId(undefined)} />
        </Space>
        <Descriptions bordered size="small" column={{ xs: 1, sm: 2 }} items={[
          { key: 'client', label: 'Клиент', children: membership.client ? personName(membership.client) : '—' },
          { key: 'plan', label: 'Услуга / тариф', children: membership.serviceTitle || membership.pricingPlan?.name || 'Индивидуальный' },
          { key: 'unitPrice', label: 'Стоимость 1 занятия', children: money(membership.pricePerLesson) },
          { key: 'earned', label: 'Отзанимался на сумму', children: money(membership.recognizedRevenue) },
          { key: 'deferred', label: 'Переходит на следующий месяц', children: money(deferredBalance(membership)) },
          { key: 'method', label: 'Способ оплаты', children: paymentMethods.find(option => option.value === membership.paymentMethod)?.label ?? '—' },
        ]} />
        <SharedMembershipAccess membershipId={membership.id} ownerClientId={membership.client?.id} members={membership.members} active={membership.isActive} />
        <ProfileSection title="Оплата" icon="payments">
          {membership.payments.length ? <List dataSource={membership.payments} renderItem={payment => <List.Item>
            <Space><Tag color={payment.status === 'PAID' ? 'green' : 'gold'}>{payment.status}</Tag><strong>{money(payment.amount)}</strong>
              <span>{dateTime(payment.paidAt || payment.createdAt)}</span></Space>
          </List.Item>} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Начисления нет" />}
        </ProfileSection>
        <ProfileSection title="Занятия и списания" icon="calendar">
          {membership.operations.length ? <List dataSource={membership.operations} renderItem={operation => <List.Item>
            <Space wrap><Tag className={operation.type === 'DEBIT' ? 'crm-tag crm-tag--warning' : 'crm-tag crm-tag--accent'}>{operation.type}</Tag>
              <strong>{operation.amount > 0 ? '+' : ''}{operation.amount}</strong>
              <span>{operation.lesson ? `${dateTime(operation.lesson.startTime)} · ${operation.lesson.service.title || operation.lesson.service.name}` : operation.reason}</span></Space>
          </List.Item>} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Операций нет" />}
        </ProfileSection>
      </Space>}
    </DetailsModal>
  </>
}

