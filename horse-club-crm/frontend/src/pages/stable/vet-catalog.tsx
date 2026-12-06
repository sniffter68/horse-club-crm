import { useState } from 'react'
import { useList } from '@refinedev/core'
import { Alert, App, Button, Checkbox, Form, Input, InputNumber, Select, Space, Tag, Typography } from 'antd'
import { useRoleAccess } from '../../access'
import { ResponsiveTable } from '../../components/ResponsiveTable'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { isHorseUuid } from './horseId'
import { StableEntryModal } from './shared'
import { dopingLabels, specialistRoles, type RecordType, type VetSpecialist } from './vet-record-types'

type CatalogResource = 'vet/procedures' | 'vet/medications' | 'vet-specialists'
interface VetCatalogItem extends Partial<VetSpecialist> {
  id: string; category?: string; name: string; isActive: boolean;
  code?: string; note?: string | null; requiresVet?: boolean; workPauseDays?: number | null; recordType?: RecordType;
  tradeNames?: string | null; usage?: string | null; dopingStatus?: keyof typeof dopingLabels; rxOnly?: boolean;
}
const labels = { 'vet/procedures': 'Ветеринарные процедуры', 'vet/medications': 'Ветеринарные препараты', 'vet-specialists': 'Врачи, ковали и клиники' }
const searchFilter = (q: string) => q ? [{ field: 'q', operator: 'contains' as const, value: q }] : []

export function VetCatalogPicker({ resource, current, value, onChange, onItem, id }: {
  resource: CatalogResource; current?: Pick<VetCatalogItem, 'id' | 'name'> | null;
  value?: string | null; onChange?: (value: string | null) => void; onItem?: (item: VetCatalogItem) => void; id?: string;
}) {
  const [search, setSearch] = useState('')
  const { result, query } = useList<VetCatalogItem>({ resource, pagination: { currentPage: 1, pageSize: 50 },
    filters: [{ field: 'active', operator: 'eq', value: true }, ...searchFilter(search)], queryOptions: { retry: false } })
  const options = result.data.filter(item => isHorseUuid(item.id)).map(item => ({ value: item.id,
    label: item.code ? `${item.code} · ${item.name}` : item.role ? `${item.name} · ${specialistRoles[item.role]}` : item.name }))
  if (current && current.id === value && !options.some(option => option.value === current.id)) options.push({ value: current.id, label: current.name })
  return <Select id={id} value={value ?? undefined} allowClear showSearch filterOption={false} onSearch={setSearch}
    loading={query.isFetching} placeholder="Поиск по справочнику" options={options}
    notFoundContent={query.isError ? 'Не удалось загрузить справочник' : 'Ничего не найдено'}
    onChange={next => {
      onChange?.(next ?? null)
      const item = result.data.find(row => row.id === next)
      if (item) onItem?.(item)
    }} />
}

function CatalogEditor({ resource, item, onClose, onSaved }: {
  resource: CatalogResource; item?: VetCatalogItem; onClose: () => void; onSaved: () => void;
}) {
  const [form] = Form.useForm<Omit<VetCatalogItem, 'id'>>()
  const procedure = resource === 'vet/procedures'
  const specialist = resource === 'vet-specialists'
  return <StableEntryModal variant="drawer" title={item ? 'Редактировать позицию' : 'Добавить позицию'} form={form}
    initialValues={item ? { ...item } : { isActive: true, requiresVet: true, rxOnly: true, dopingStatus: 'CHECK', role: 'VET' }}
    submitLabel="Сохранить" onClose={onClose} onSaved={onSaved} resources={[resource]}
    save={values => {
      const url = `${API_URL}/${resource}`
      if (!item) return httpClient.post(url, values)
      if (!isHorseUuid(item.id)) throw new Error('Некорректный идентификатор позиции')
      return httpClient.patch(`${url}/${item.id}`, values)
    }}>
    <Form.Item name="name" label={specialist ? 'Имя или название' : 'Название'} rules={[{ required: true, whitespace: true }]}><Input maxLength={specialist ? 200 : 250} /></Form.Item>
    {!specialist && <Form.Item name="category" label="Категория" rules={[{ required: true, whitespace: true }]}><Input maxLength={250} /></Form.Item>}
    {specialist ? <>
      <Form.Item name="role" label="Специализация" rules={[{ required: true }]}><Select options={Object.entries(specialistRoles).map(([value, label]) => ({ value, label }))} /></Form.Item>
      <Form.Item name="phone" label="Телефон"><Input type="tel" maxLength={100} /></Form.Item>
      <Form.Item name="contactNote" label="Как связаться"><Input.TextArea maxLength={4000} /></Form.Item>
    </> : procedure ? <>
      <Form.Item name="code" label="Код" rules={[{ required: true, pattern: /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/ }]}><Input maxLength={50} /></Form.Item>
      <Form.Item name="note" label="Примечание"><Input.TextArea maxLength={4000} /></Form.Item>
      <Form.Item name="workPauseDays" label="Пауза в работе (дней)"><InputNumber min={0} max={3650} precision={0} /></Form.Item>
      <Form.Item name="requiresVet" valuePropName="checked"><Checkbox>Требуется ветеринар</Checkbox></Form.Item>
    </> : <>
      <Form.Item name="tradeNames" label="Торговые названия"><Input maxLength={4000} /></Form.Item>
      <Form.Item name="usage" label="Применение"><Input.TextArea maxLength={4000} /></Form.Item>
      <Form.Item name="dopingStatus" label="Допинг-статус"><Select options={Object.entries(dopingLabels).map(([value, label]) => ({ value, label }))} /></Form.Item>
      <Form.Item name="rxOnly" valuePropName="checked"><Checkbox>Отпускается по рецепту</Checkbox></Form.Item>
    </>}
    <Form.Item name="isActive" valuePropName="checked"><Checkbox>Активная позиция</Checkbox></Form.Item>
  </StableEntryModal>
}

export function VetCatalogPage({ resource }: { resource: CatalogResource }) {
  const { permissions, canWriteVetRecords } = useRoleAccess()
  const { modal } = App.useApp()
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [editor, setEditor] = useState<VetCatalogItem | 'new'>()
  const [error, setError] = useState<string>()
  const { result, query } = useList<VetCatalogItem>({ resource, pagination: { currentPage: page, pageSize: 20 },
    filters: searchFilter(search), queryOptions: { enabled: permissions.healthRead, retry: false } })
  if (!permissions.healthRead) return <Alert type="info" message="Справочник недоступен вашей роли" />
  const procedure = resource === 'vet/procedures'
  const specialist = resource === 'vet-specialists'
  const remove = (item: VetCatalogItem) => {
    if (!isHorseUuid(item.id)) return
    modal.confirm({ title: `Удалить «${item.name}»?`, okText: 'Удалить', cancelText: 'Отмена', okButtonProps: { danger: true },
      onOk: async () => {
        setError(undefined)
        try {
          await httpClient.delete(`${API_URL}/${resource}/${item.id}`)
          if (page > 1 && result.data.length === 1) setPage(page - 1)
          else await query.refetch()
        } catch (cause) {
          setError(toHttpError(cause).message)
        }
      } })
  }
  return <section className="stable-section">
    <Typography.Title level={2}>{labels[resource]}</Typography.Title>
    <Space wrap>
      <Input.Search aria-label="Поиск по справочнику" placeholder="Поиск по справочнику" allowClear
        onSearch={value => { setSearch(value.trim()); setPage(1) }} />
      {canWriteVetRecords && <Button type="primary" onClick={() => setEditor('new')}>Добавить</Button>}
    </Space>
    {error && <Alert type="error" showIcon message={error} />}
    {query.isError && <Alert type="error" showIcon message="Не удалось загрузить справочник"
      action={<Button onClick={() => void query.refetch()}>Повторить</Button>} />}
    <ResponsiveTable<VetCatalogItem> rowKey="id" loading={query.isLoading} dataSource={result.data}
      pagination={{ current: page, pageSize: 20, total: result.total, showSizeChanger: false, onChange: setPage }} columns={[
        { title: 'Название', key: 'name', render: (_, item) => <><strong>{item.name}</strong><div>{item.code ?? item.tradeNames}</div></> },
        ...(specialist ? [
          { title: 'Специализация', key: 'role', render: (_: unknown, item: VetCatalogItem) => item.role && specialistRoles[item.role] },
          { title: 'Телефон', dataIndex: 'phone' },
          { title: 'Как связаться', dataIndex: 'contactNote' },
        ] : [{ title: 'Категория', dataIndex: 'category' },
        { title: procedure ? 'Примечание' : 'Применение', dataIndex: procedure ? 'note' : 'usage' },
        { title: procedure ? 'Пауза в работе' : 'Допинг-статус', key: 'details', render: (_: unknown, item: VetCatalogItem) => procedure
          ? item.workPauseDays == null ? '—' : `${item.workPauseDays} дн.` : dopingLabels[item.dopingStatus ?? 'CHECK'] },
        ]),
        { title: 'Статус', key: 'active', render: (_, item) => <Tag className={`crm-tag crm-tag--${item.isActive ? 'success' : 'accent'}`}>{item.isActive ? 'Активна' : 'Отключена'}</Tag> },
        ...(canWriteVetRecords ? [{ title: 'Действия', key: 'actions', render: (_: unknown, item: VetCatalogItem) => <Space wrap>
          <Button size="small" onClick={() => setEditor(item)}>Редактировать</Button>
          <Button size="small" danger onClick={() => remove(item)}>Удалить</Button>
        </Space> }] : []),
      ]} />
    {editor && canWriteVetRecords && <CatalogEditor resource={resource} item={editor === 'new' ? undefined : editor}
      onClose={() => setEditor(undefined)} onSaved={() => { setEditor(undefined); void query.refetch() }} />}
  </section>
}
