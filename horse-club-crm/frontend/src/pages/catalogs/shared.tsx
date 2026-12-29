import { ClubHeading } from '../../components/ClubHeading'
import { clubResourceIcon } from '../../components/ClubIcon'
import { LiveSearch } from '../../components/LiveSearch'
import { recordSuggestion } from '../../components/searchText'
import { isUuid } from '../../uuid'
import { ServiceCancellationAction } from '../../components/ServiceCancellationAction'
import type { ReactNode } from 'react'
import { useContext, useEffect, useRef, useState } from 'react'
import { CatalogDrawerForm } from './EditDrawer'
import { CatalogEditContext } from './editContext'
import { CatalogFormActivity } from './CatalogFormActivity'
import { type BaseRecord, type HttpError } from '@refinedev/core'
import { Create, CreateButton, Edit, List, EditButton, DeleteButton, useForm, useTable } from '@refinedev/antd'
import { Alert, Button, Checkbox, Empty, Form, Input, InputNumber, Pagination, Result, Select, Space, Spin, Tag, type TableColumnsType } from 'antd'
import { DeleteOutlined, EditOutlined, PlusOutlined, SaveOutlined, SearchOutlined } from '@ant-design/icons'
import { useCatalogPermissions } from './permissions'
import { ResponsiveTable } from '../../components/ResponsiveTable'
import { RowActions } from '../../components/RowActions'
import { ConfigurableTable } from '../../components/ConfigurableTable'
import { toHttpError } from '../../httpClient'
import { notifyApiFailure } from '../../apiFeedback'

export function CatalogList<T extends BaseRecord>({ resource, title, columns, extraActions, editAction, layout, toolbar, storageKey, defaultHiddenColumns, onSearchSelect, renderCard, presentation }: {
  resource: string; title: string; columns: TableColumnsType<T>; extraActions?: (record: T) => ReactNode; layout?: 'clients'; toolbar?: ReactNode
  storageKey?: string; defaultHiddenColumns?: readonly string[]; onSearchSelect?: (id: string) => void
  editAction?: (record: T) => ReactNode
  renderCard?: (record: T, actions: ReactNode) => ReactNode
  presentation?: { pageSize: number; subtitle?: string; titleCreate?: boolean; filter?: (record: T) => boolean; summary?: (rows: readonly T[], total?: number) => ReactNode; onDataUpdated?: () => void }
}) {
  const { canManage, role } = useCatalogPermissions(resource)
  const [view, setView] = useState<'cards' | 'table'>('cards')
  const { tableProps, searchFormProps, tableQuery, sorters, filters, currentPage, pageSize, setCurrentPage } = useTable<T, HttpError, { q?: string; clientType?: string; archive?: string; includeArchived?: boolean }>({
    resource, pagination: { pageSize: presentation?.pageSize ?? 10 }, sorters: { mode: 'server' },
    queryOptions: { retry: (count, error) => (error.statusCode === 0 || error.statusCode >= 500) && count < 2 },
    onSearch: ({ q, clientType, archive, includeArchived }) => [{ field: 'q', operator: 'contains', value: q?.trim() ?? '' },
      ...(resource === 'clients' ? [{ field: 'clientType', operator: 'eq' as const, value: clientType || undefined },
        { field: 'includeArchived', operator: 'eq' as const, value: archive === 'all' ? 'true' : undefined },
        { field: 'archivedOnly', operator: 'eq' as const, value: archive === 'archived' ? 'true' : undefined }] : []),
      ...(resource === 'horses' ? [{ field: 'includeArchived', operator: 'eq' as const, value: includeArchived ? 'true' : undefined }] : [])],
  })
  const total = tableQuery.data?.total
  const lastPresentationData = useRef(0)
  const onPresentationDataUpdated = presentation?.onDataUpdated
  useEffect(() => {
    if (!onPresentationDataUpdated || !tableQuery.dataUpdatedAt) return
    if (lastPresentationData.current && lastPresentationData.current !== tableQuery.dataUpdatedAt) onPresentationDataUpdated()
    lastPresentationData.current = tableQuery.dataUpdatedAt
  }, [tableQuery.dataUpdatedAt, onPresentationDataUpdated])
  useEffect(() => {
    if (total === undefined || tableQuery.isFetching) return
    const lastPage = Math.max(1, Math.ceil(total / pageSize))
    if (currentPage > lastPage) setCurrentPage(lastPage)
  }, [total, pageSize, currentPage, setCurrentPage, tableQuery.isFetching])
  const sortedColumns = columns.map(column => {
    const sorter = sorters.find(item => item.field === column.key)
    return { ...column, sortOrder: sorter ? (sorter.order === 'asc' ? 'ascend' as const : 'descend' as const) : null }
  })
  const actions: TableColumnsType<T> = canManage ? [{
    key: 'actions', title: 'Действия', width: layout === 'clients' ? 220 : storageKey ? 180 : 250, fixed: layout === 'clients' || storageKey ? 'right' : undefined, align: 'left',
    render: (_: unknown, record: T) => <Space wrap>
      {resource === 'horses' && record.deletedAt ? null : editAction ? editAction(record) : <EditButton resource={resource} recordItemId={record.id} size="small" aria-label="Редактировать" icon={<EditOutlined />}>Редактировать</EditButton>}
      {extraActions?.(record)}
      {resource === 'boarding-contracts' && <ServiceCancellationAction resource="boarding-contracts" id={String(record.id)} label="Отменить постой" />}
      {!(resource === 'horses' && record.deletedAt) && resource !== 'stalls' && resource !== 'boarding-contracts' && resource !== 'clients' && (resource !== 'horse-health-logs' || role !== 'TRAINER') && <DeleteButton resource={resource} recordItemId={record.id} size="small" aria-label="Удалить" icon={<DeleteOutlined />}
        successNotification={resource === 'horses' ? () => ({ type: 'success', message: 'Лошадь удалена из клуба', description: 'Если у лошади была история, она сохранена в архиве.' }) : undefined}
        confirmTitle={resource === 'horses' ? 'Удалить лошадь из клуба? Если по лошади есть история занятий или постоя, она будет перенесена в архив с сохранением всех отчётов' : 'Удалить запись?'} confirmOkText="Удалить" confirmCancelText="Отмена">Удалить</DeleteButton>}
    </Space>,
  }] : []
  const controls = <Form noValidate {...searchFormProps} initialValues={{ ...searchFormProps.initialValues, clientType: filters.find(filter => 'field' in filter && filter.field === 'clientType')?.value }} layout="inline" className="crm-list-toolbar">
      <Form.Item name="q" style={{ width: 320, maxWidth: '100%' }}>
        <LiveSearch onSearch={() => searchFormProps.form?.submit()} loading={tableQuery.isFetching}
          suggestions={(tableQuery.data?.data ?? []).flatMap(row => { const item = recordSuggestion(row); return item ? [item] : [] })}
          onSelectSuggestion={id => { if (isUuid(id)) onSearchSelect?.(id) }} />
      </Form.Item>
      {resource === 'clients' && <Form.Item name="clientType"><Select aria-label="Тип клиента" allowClear placeholder="Все клиенты" style={{ width: 200 }}
        onChange={() => searchFormProps.form?.submit()} options={[{ value: 'REGULAR', label: 'Постоянные' }, { value: 'ONE_TIME', label: 'Разовые' }]} /></Form.Item>}
      {resource === 'clients' && <Form.Item name="archive" initialValue={filters.some(f => 'field' in f && f.field === 'archivedOnly' && f.value === 'true') ? 'archived' : filters.some(f => 'field' in f && f.field === 'includeArchived' && f.value === 'true') ? 'all' : 'active'}>
        <Select aria-label="Архив клиентов" style={{ width: 190 }} onChange={() => searchFormProps.form?.submit()}
          options={[{ value: 'all', label: 'Все' }, { value: 'active', label: 'Только активные' }, { value: 'archived', label: 'Архив' }]} />
      </Form.Item>}
      {resource === 'horses' && <Form.Item name="includeArchived" valuePropName="checked"
        initialValue={filters.some(f => 'field' in f && f.field === 'includeArchived' && f.value === 'true')}>
        <Checkbox onChange={() => searchFormProps.form?.submit()}>Показать архивных</Checkbox>
      </Form.Item>}
      <Button htmlType="submit" icon={<SearchOutlined />}>Найти</Button>
      {toolbar}
      {renderCard && <Space.Compact role="group" aria-label="Вид каталога">
        <Button type={view === 'cards' ? 'primary' : 'default'} aria-pressed={view === 'cards'} onClick={() => setView('cards')}>Карточки</Button>
        <Button type={view === 'table' ? 'primary' : 'default'} aria-pressed={view === 'table'} onClick={() => setView('table')}>Таблица</Button>
      </Space.Compact>}
      {canManage && !presentation?.titleCreate && <CreateButton resource={resource} icon={<PlusOutlined />}>{resource === 'clients' ? 'Добавить клиента' : resource === 'horses' ? 'Добавить лошадь' : 'Создать'}</CreateButton>}
    </Form>
  const cardView = Boolean(renderCard && view === 'cards')
  const allRows = tableProps.dataSource ?? []
  const rows = presentation?.filter ? allRows.filter(presentation.filter) : allRows
  return <List title={presentation?.subtitle ? <div><Space size={8}><ClubHeading icon={clubResourceIcon(resource)}>{title}</ClubHeading>{total !== undefined && <Tag>{total}</Tag>}</Space><div className="catalog-presentation-subtitle">{presentation.subtitle}</div></div> : <Space size={8}><ClubHeading icon={clubResourceIcon(resource)}>{title}</ClubHeading>{total !== undefined && <Tag>{total}</Tag>}</Space>} canCreate={false}
    headerButtons={presentation?.titleCreate && canManage ? <CreateButton resource={resource} icon={<PlusOutlined />}>Добавить лошадь</CreateButton> : undefined}>
    {(!storageKey || cardView) && <div className="catalog-table-toolbar">{controls}</div>}
    {presentation?.summary?.(allRows, total)}
    {tableQuery.error && <Alert type="error" showIcon message="Не удалось загрузить каталог" description={tableQuery.error.message} />}
    {cardView && renderCard ? <Spin spinning={tableQuery.isFetching}>
      {rows.length ? <div className="catalog-card-grid">{rows.map((row, index) => {
        const menu = actions[0]?.render?.(undefined, row, index) as ReactNode
        return <div key={String(row.id)}>{renderCard(row, menu ? <RowActions>{menu}</RowActions> : null)}</div>
      })}</div> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Нет данных" />}
      <Pagination className="catalog-cards-pagination" current={currentPage} pageSize={pageSize} total={total ?? 0}
        showSizeChanger pageSizeOptions={[10, 20, 50]} hideOnSinglePage={(total ?? 0) <= pageSize}
        onChange={(current, size) => tableProps.onChange?.({ current, pageSize: size }, {}, {}, { action: 'paginate', currentDataSource: [...allRows] })}
        showTotal={count => `Всего: ${count}`} />
    </Spin> : storageKey ? <ConfigurableTable<T> {...tableProps} dataSource={rows} rowKey="id" storageKey={storageKey} defaultHiddenColumns={defaultHiddenColumns}
      columns={[...sortedColumns, ...actions]} toolbar={controls}
      pagination={{ ...tableProps.pagination, showSizeChanger: true, pageSizeOptions: [10, 20, 50], showTotal: total => `Всего: ${total}` }} /> : <ResponsiveTable<T> {...tableProps} compact rowKey="id" columns={[...sortedColumns, ...actions]}
      className={layout === 'clients' ? 'clients-table' : undefined}
      tableLayout={layout === 'clients' ? 'fixed' : undefined}
      scroll={layout === 'clients' ? { x: [...sortedColumns, ...actions].reduce((width, column) => width + (typeof column.width === 'number' ? column.width : 0), 0) } : { x: 'max-content' }}
      pagination={{ ...tableProps.pagination, showSizeChanger: true, pageSizeOptions: [10, 20, 50], showTotal: total => `Всего: ${total}` }} />}
  </List>
}

export function CatalogForm<T extends BaseRecord, V extends object>({ resource, action, title, defaults, toPayload, children }: {
  resource: string; action: 'create' | 'edit'; title: string; defaults?: Partial<V>; toPayload?: (values: V) => V; children: ReactNode
}) {
  const drawer = useContext(CatalogEditContext)
  const { canManage, isLoading } = useCatalogPermissions(resource)
  if (isLoading) return <Spin />
  if (!canManage) return <Result status="403" title="Доступ только для чтения" subTitle="Изменять каталоги могут администратор и менеджер." />
  if (drawer) return <CatalogDrawerForm<T, V> resource={resource} title={title} toPayload={toPayload}>{children}</CatalogDrawerForm>
  return <WritableCatalogForm<T, V> resource={resource} action={action} title={title} defaults={defaults} toPayload={toPayload}>{children}</WritableCatalogForm>
}

function WritableCatalogForm<T extends BaseRecord, V extends object>({ resource, action, title, defaults, toPayload, children }: {
  resource: string; action: 'create' | 'edit'; title: string; defaults?: Partial<V>; toPayload?: (values: V) => V; children: ReactNode
}) {
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string>()
  const pending = useRef(false)
  const { formProps, saveButtonProps, formLoading, query } = useForm<T, HttpError, V>({ resource, action, redirect: 'list',
    successNotification: { type: 'success', message: action === 'create' ? 'Запись создана' : 'Изменения сохранены' },
    queryOptions: { retry: (count, error) => (error.statusCode === 0 || error.statusCode >= 500) && count < 2 },
  })
  const submit = async (values: V) => {
    if (pending.current || uploading) return
    pending.current = true; setSaving(true); setSaveError(undefined)
    try { await formProps.onFinish?.(toPayload ? toPayload(values) : values) }
    catch (cause) { const failure = toHttpError(cause); setSaveError(failure.message); notifyApiFailure(failure) }
    finally { pending.current = false; setSaving(false) }
  }
  const Wrapper = action === 'create' ? Create : Edit
  return <CatalogFormActivity.Provider value={setUploading}><Wrapper title={title} isLoading={formLoading} canDelete={false}
    saveButtonProps={{ ...saveButtonProps, children: <><SaveOutlined /> Сохранить</>, 'aria-label': 'Сохранить', loading: saving || saveButtonProps.loading, disabled: saving || saveButtonProps.disabled || !!query?.error || uploading }}>
    {saveError && <Alert type="error" role="alert" showIcon message={saveError} />}
    {query?.error ? <Alert type="error" showIcon message="Не удалось загрузить запись" description={query.error.message} /> :
      <Form<V> {...formProps} noValidate disabled={saving} onFinish={submit} layout="vertical" style={{ maxWidth: 720 }}
        initialValues={action === 'create' ? defaults : formProps.initialValues}>
        {children}
      </Form>}
  </Wrapper></CatalogFormActivity.Provider>
}

export function TextField({ name, label, required = false, max = 150, multiline = false, email = false }: {
  name: string; label: string; required?: boolean; max?: number; multiline?: boolean; email?: boolean
}) {
  return <Form.Item name={name} label={label} rules={[
    { required, whitespace: required, message: `Заполните поле «${label}»` },
    { max, message: `Не более ${max} символов` },
    ...(email ? [{ type: 'email' as const, message: 'Введите корректный email' }] : []),
  ]} normalize={(value: string) => email && value === '' ? null : value}>
    {multiline ? <Input.TextArea aria-label={label} rows={4} maxLength={max} /> : <Input aria-label={label} maxLength={max} />}
  </Form.Item>
}

export function NumberField({ name, label, min = 0, max = 1440, precision = 0, required = true }: {
  name: string; label: string; min?: number; max?: number; precision?: number; required?: boolean
}) {
  return <Form.Item name={name} label={label} rules={[
    { required, message: `Заполните поле «${label}»` },
    { type: precision === 0 ? 'integer' : 'number', min, max, transform: (value: unknown) => value == null ? value : Number(value), message: `Допустимо от ${min} до ${max}` },
  ]} getValueProps={(value: unknown) => ({ value: value === undefined || value === null ? undefined : Number(value) })}>
    <InputNumber aria-label={label} min={min} max={max} precision={precision} style={{ width: '100%' }} />
  </Form.Item>
}

export function BooleanField({ name, label }: { name: string; label: string }) {
  return <Form.Item name={name} valuePropName="checked"><Checkbox>{label}</Checkbox></Form.Item>
}

