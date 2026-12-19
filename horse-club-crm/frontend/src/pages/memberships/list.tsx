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
import { Button, Descriptions, Empty, Form, List, Progress, Select, Space, Tag, Typography } from 'antd'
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
      <Form noValidate {...searchFormProps} initialValues={{ state: 'active' }} layout="inline" style={{ marginBottom: 20 }}><Form.Item name="q">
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
      <Typography.Paragraph role="status">Найдено: {tableProps.pagination && tableProps.pagination.total || 0}</Typography.Paragraph>
      <Typography.Paragraph type="secondary">Сортировка по заголовкам применяется к текущей странице.</Typography.Paragraph>
      <ConfigurableTable<Membership> storageKey="horse_crm_memberships_columns_v1" {...tableProps} dataSource={sortedMemberships} rowKey="id" columns={[
        { key: 'client', fixed: 'left', width: 180, ...sortable('client', 'Клиент'), render: (_: unknown, record) => <CardLink onClick={() => setSelectedId(record.id)}>{record.client ? personName(record.client) : '—'}</CardLink> },
        { key: 'plan', width: 170, ...sortable('service', 'Услуга / тариф'), render: (_: unknown, record) => membershipServiceTitle(record) },
        { key: 'price', align: 'right', width: 120, ...sortable('price', 'Стоимость'), render: (_: unknown, record) => money(record.totalPrice) },
        { key: 'lessons', align: 'right', width: 120, ...sortable('lessons', 'Остаток занятий'), render: (_: unknown, record) => `${record.remainedLessons} / ${record.totalLessons}` },
        { key: 'validUntil', width: 110, dataIndex: 'validUntil', ...sortable('validUntil', 'Действует до'), render: dateOnly },
        { key: 'isActive', align: 'center', width: 120, dataIndex: 'isActive', ...sortable('status', 'Статус'), render: (active: boolean) => <Tag color={active ? 'green' : 'default'}>{active ? 'Активен' : 'Неактивен'}</Tag> },
      ]} />
    </RefineList>
    <DetailsModal<MembershipDetails> resource="memberships" id={selectedId} title="Карточка абонемента" onClose={() => setSelectedId(undefined)}>
      {membership => <Space direction="vertical" size="large" style={{ width: '100%' }}>
        <Space wrap>
          <MembershipRefundModal membership={membership} />
          <ArchiveAction resource="memberships" id={membership.id} archived={Boolean(membership.deletedAt || membership.cancelledAt)} onChanged={() => setSelectedId(undefined)} />
        </Space>
        <Descriptions bordered size="small" column={{ xs: 1, sm: 2 }} items={[
          { key: 'client', label: 'Клиент', children: membership.client ? personName(membership.client) : '—' },
          { key: 'plan', label: 'Услуга / тариф', children: membership.serviceTitle || membership.pricingPlan?.name || 'Индивидуальный' },
          { key: 'price', label: 'Стоимость', children: money(membership.totalPrice) },
          { key: 'unitPrice', label: 'Стоимость 1 занятия', children: money(membership.pricePerLesson) },
          { key: 'earned', label: 'Отзанимался на сумму', children: money(membership.recognizedRevenue) },
          { key: 'deferred', label: 'Переходит на следующий месяц', children: money(deferredBalance(membership)) },
          { key: 'method', label: 'Способ оплаты', children: paymentMethods.find(option => option.value === membership.paymentMethod)?.label ?? '—' },
          { key: 'validUntil', label: 'Действует до', children: dateOnly(membership.validUntil) },
          { key: 'status', label: 'Статус', children: <Tag color={membership.isActive ? 'green' : 'default'}>{membership.cancelledAt ? 'Аннулирован' : membership.isActive ? 'Активен' : 'Неактивен'}</Tag> },
        ]} />
        <Progress percent={membership.totalLessons ? Math.round(membership.remainedLessons / membership.totalLessons * 100) : 0}
          format={() => `${membership.remainedLessons} / ${membership.totalLessons} занятий`} />
        <SharedMembershipAccess membershipId={membership.id} ownerClientId={membership.client?.id} members={membership.members} active={membership.isActive} />
        <section><Typography.Title level={5}>Оплата</Typography.Title>
          {membership.payments.length ? <List dataSource={membership.payments} renderItem={payment => <List.Item>
            <Space><Tag color={payment.status === 'PAID' ? 'green' : 'gold'}>{payment.status}</Tag><strong>{money(payment.amount)}</strong>
              <span>{dateTime(payment.paidAt || payment.createdAt)}</span></Space>
          </List.Item>} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Начисления нет" />}
        </section>
        <section><Typography.Title level={5}>Занятия и списания</Typography.Title>
          {membership.operations.length ? <List dataSource={membership.operations} renderItem={operation => <List.Item>
            <Space wrap><Tag className={operation.type === 'DEBIT' ? 'crm-tag crm-tag--warning' : 'crm-tag crm-tag--accent'}>{operation.type}</Tag>
              <strong>{operation.amount > 0 ? '+' : ''}{operation.amount}</strong>
              <span>{operation.lesson ? `${dateTime(operation.lesson.startTime)} · ${operation.lesson.service.title || operation.lesson.service.name}` : operation.reason}</span></Space>
          </List.Item>} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Операций нет" />}
        </section>
      </Space>}
    </DetailsModal>
  </>
}

