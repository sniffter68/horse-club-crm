import { isAdministrativeRole } from '../../administrativeRole'
import { useState } from 'react'
import { useCustom } from '@refinedev/core'
import { useSelect } from '@refinedev/antd'
import { Alert, App, Button, Card, DatePicker, Form, List, Modal, Select, Space, Tag, Timeline, Typography } from 'antd'
import type { Dayjs } from 'dayjs'
import dayjs from 'dayjs'
import { DateTime } from 'luxon'
import ruDatePicker from 'antd/es/date-picker/locale/ru_RU'
import { Link, useSearchParams } from 'react-router-dom'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { useRoleAccess } from '../../access'
import { ResponsiveTable } from '../../components/ResponsiveTable'
import { dateOnly } from '../cards/format'
import { toInstant } from '../schedule/time'
import { StableEntryModal, StableListState } from './shared'
import { stablePagination } from './pagination'
import { useStableList } from './useStableList'
import { isHorseUuid } from './horseId'
import { VetRecordForm } from './vet-record-form'
import { dueLabels, healthStatuses, recordTypes, type HealthStatus, type RecordType, type VetBucket, type VetHorse, type VetRecord, type VetReminder, type VetSummary } from './vet-record-types'
import { VetPrint } from './vet-print'
import { vetTypes } from './types'

function HealthEditor({ horse, onClose, onSaved }: { horse: VetHorse; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm<{ healthStatus: HealthStatus; quarantineUntil?: Dayjs | null }>()
  const status = Form.useWatch('healthStatus', form) || horse.healthStatus
  return <StableEntryModal variant="drawer" title={`Здоровье: ${horse.name}`} form={form} submitLabel="Сохранить здоровье" onClose={onClose} onSaved={onSaved}
    save={async values => { await httpClient.patch(`${API_URL}/vet/horses/${horse.id}/health-status`, { healthStatus: values.healthStatus,
      quarantineUntil: values.healthStatus === 'QUARANTINE' && values.quarantineUntil ? values.quarantineUntil.format('YYYY-MM-DD') : null }); window.dispatchEvent(new Event('horse-status-changed')) }}>
    <Typography.Paragraph>Карантин, лечение и выбытие запрещают новые назначения на тренировки. Предстоящие занятия можно проверить в карточке лошади.</Typography.Paragraph>
    <Form.Item name="healthStatus" label="Состояние здоровья" initialValue={horse.healthStatus || 'HEALTHY'} rules={[{ required: true }]}><Select aria-label="Состояние здоровья" options={Object.entries(healthStatuses).map(([value, label]) => ({ value, label }))} /></Form.Item>
    {status === 'QUARANTINE' && <Form.Item name="quarantineUntil" label="Карантин до (необязательно)"
      extra="Срок действует до конца выбранного дня по Москве. Без даты карантин снимается вручную."
      initialValue={horse.quarantineUntil ? dayjs(DateTime.fromISO(horse.quarantineUntil, { zone: 'Europe/Moscow' }).toISODate()) : undefined}><DatePicker locale={ruDatePicker} format="DD.MM.YYYY" /></Form.Item>}
  </StableEntryModal>
}
function DueTag({ record }: { record: VetRecord }) {
  if (!record.nextDueDate) return <span>—</span>
  const { text, color } = dueLabels[record.dueStatus ?? 'current']
  return <Space direction="vertical" size={0} className="vet-record-due">
    <Tag className={`crm-tag crm-tag--${color}`}>{dateOnly(record.nextDueDate)} · {text}</Tag>
    {record.reminderAt && record.dueStatus === 'current' && <Typography.Text type="secondary">Напоминание с {dateOnly(record.reminderAt)}</Typography.Text>}
  </Space>
}
function VetPassport({ horseId, onClose }: { horseId: string; onClose: () => void }) {
  return <Modal open title="Ветеринарная карта" width={1100} onCancel={onClose} footer={null}>
    <VetPrint kind="passport" horseId={horseId} allowExport />
  </Modal>
}

export function VetRecordsJournal({ horseId, scope = 'horse' }: { horseId?: string; scope?: 'horse' | 'all' }) {
  const { role, permissions, canWriteVetRecords: manage } = useRoleAccess()
  const manageHealth = permissions.healthWrite && (isAdministrativeRole(role) || role === 'MANAGER' || role === 'VET')
  const enabled = permissions.healthRead && (scope === 'all' || isHorseUuid(horseId))
  const [search, setSearch] = useSearchParams()
  const [localPage, setLocalPage] = useState(1)
  const [type, setType] = useState<RecordType>()
  const [horseFilter, setHorseFilter] = useState<string>()
  const [due, setDue] = useState<'overdue' | 'soon'>()
  const [range, setRange] = useState<[Dayjs | null, Dayjs | null] | null>(null)
  const [bucket, setBucket] = useState<VetBucket>()
  const [editor, setEditor] = useState<VetRecord | 'new'>()
  const [health, setHealth] = useState<VetHorse>()
  const [passport, setPassport] = useState<string>()
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string>()
  const { modal, message } = App.useApp()
  const { page, offset } = stablePagination(scope === 'all' ? search.get('page') : localPage)
  const setPage = (p: number) => scope === 'all' ? setSearch(previous => { previous.set('page', String(p)); return previous }) : setLocalPage(p)
  const params = new URLSearchParams({ offset: String(offset), limit: '20' })
  const selectedHorse = horseId ?? horseFilter
  if (isHorseUuid(selectedHorse)) params.set('horseId', selectedHorse)
  if (type) params.set('type', type)
  if (due) params.set('due', due)
  if (range?.[0]) params.set('from', toInstant(`${range[0].format('YYYY-MM-DD')}T00:00`))
  if (range?.[1]) params.set('to', toInstant(`${range[1].format('YYYY-MM-DD')}T23:59:59.999`))
  const records = useStableList<VetRecord>(`vet/records?${params}`, { enabled, horseIdRequired: scope === 'horse' })
  const { query: summaryQuery } = useCustom<VetSummary>({ url: `${API_URL}/vet/summary`, method: 'get', errorNotification: false,
    config: { query: isHorseUuid(selectedHorse) ? { horseId: selectedHorse } : {} }, queryOptions: { enabled, retry: false, staleTime: 0 } })
  const { query: horseQuery } = useCustom<VetHorse>({ url: `${API_URL}/horses/${horseId}`, method: 'get', errorNotification: false, queryOptions: { enabled: enabled && scope === 'horse', retry: false } })
  const { selectProps } = useSelect({ resource: 'horses', optionLabel: 'name', optionValue: 'id', pagination: { pageSize: 100 }, queryOptions: { enabled: enabled && scope === 'all', retry: false } })
  const summary = summaryQuery.data?.data
  const refresh = () => { records.refresh(); void summaryQuery.refetch(); if (scope === 'horse') void horseQuery.refetch() }
  if (!enabled) return <Alert type="info" message="Журнал здоровья недоступен" />
  const remove = (r: VetRecord) => modal.confirm({ title: `Удалить «${r.title}»?`, content: 'Запись будет удалена из ветеринарной карты.', okText: 'Удалить', cancelText: 'Отмена', okButtonProps: { danger: true },
    onOk: async () => { if (!isHorseUuid(r.id)) return; setDeleting(true); setDeleteError(undefined); try { await httpClient.delete(`${API_URL}/vet/records/${r.id}`); refresh(); void message.success('Ветзапись удалена') }
      catch (error) { const failure = toHttpError(error); setDeleteError(failure.message); throw error } finally { setDeleting(false) } } })
  const actions = (r: VetRecord) => <Space wrap>
    {manage && <Button size="small" onClick={() => setEditor(r)}>Редактировать</Button>}
    {manageHealth && <Button size="small" onClick={() => setHealth(r.horse)}>Здоровье</Button>}
    {manage && <Button size="small" danger disabled={deleting} onClick={() => remove(r)}>Удалить</Button>}
  </Space>
  const document = (r: VetRecord) => r.documentUrl && /^https?:\/\//i.test(r.documentUrl) ? <a href={r.documentUrl} target="_blank" rel="noopener noreferrer">Акт / скан</a> : '—'
  const procedure = (r: VetRecord) => <><strong>{r.title}</strong><div>{recordTypes[r.type]}</div>
    {(r.catalogMedication || r.medication) && <div>{r.catalogMedication?.name ?? r.medication}</div>}
    {r.batchNumber && <div>Серия {r.batchNumber}</div>}
    {r.workPauseUntil && new Date(r.workPauseUntil) > new Date() && <Tag className="crm-tag crm-tag--warning">
      Пауза до {DateTime.fromISO(r.workPauseUntil, { zone: 'Europe/Moscow' }).toFormat('dd.MM.yyyy HH:mm')}
    </Tag>}
    {r.passportEntry && <Tag className="crm-tag crm-tag--success">В ветпаспорте</Tag>}
    {r.notes && <Typography.Paragraph style={{ whiteSpace: 'pre-wrap' }}>{r.notes}</Typography.Paragraph>}{r.cost != null && <div>{r.cost} ₽</div>}</>
  return <section aria-label="Ветзаписи" className="stable-section">
    {scope === 'all' && <Link to="/horse-health-logs">Старый журнал здоровья</Link>}
    <>
      {summaryQuery.isLoading && <p role="status">Загрузка сводки…</p>}
      {summaryQuery.isError && <Alert type="error" message="Не удалось загрузить сводку" action={<Button onClick={() => void summaryQuery.refetch()}>Повторить</Button>} />}
      {summary && <Space direction="vertical" style={{ width: '100%' }}>
        <Space wrap>{([['overdue', 'Просрочено', 'danger'], ['thisMonth', 'В этом месяце', 'warning'], ['next14Days', 'Ближайшие 14 дней', 'warning'], ['next30Days', 'Ближайшие 30 дней', 'success']] as const).map(([key, label, color]) => <Card key={key} size="small"><Button type="text" onClick={() => setBucket(bucket === key ? undefined : key)} aria-pressed={bucket === key}>{label} <Tag className={`crm-tag crm-tag--${color}`}>{(summary.reminders?.[key] ?? summary[key])?.length ?? 0}</Tag></Button></Card>)}</Space>
        {scope === 'all' && <Space wrap><strong>На карантине / лечении / выбыли:</strong>{summary.restrictedHorses?.length ? summary.restrictedHorses.map(h => <Button key={h.id} size="small" danger onClick={() => setPassport(h.id)}>{h.name} · {healthStatuses[h.healthStatus]}{h.healthStatus === 'QUARANTINE' && h.quarantineUntil && ` до ${dateOnly(h.quarantineUntil)}`}</Button>) : <span>Нет</span>}</Space>}
        {bucket && <List<VetReminder | VetRecord> rowKey="id" dataSource={summary.reminders?.[bucket] ?? summary[bucket] ?? []} locale={{ emptyText: 'Процедур в этом периоде нет' }}
          renderItem={r => <List.Item><Space wrap><Button type="link" onClick={() => setPassport(r.horseId)}>{r.horse.name}</Button>
            <span>{'eventDate' in r ? r.title ?? vetTypes[r.type] : r.title}</span>
            {'eventDate' in r ? <span>{dateOnly(r.eventDate)}</span> : <DueTag record={r} />}</Space></List.Item>} />}
      </Space>}
    </>
    {horseQuery.data?.data && <Space wrap><Tag className={`crm-tag crm-tag--${horseQuery.data.data.healthStatus === 'HEALTHY' ? 'success' : 'danger'}`}>
      {healthStatuses[horseQuery.data.data.healthStatus || 'HEALTHY']}
      {horseQuery.data.data.healthStatus === 'QUARANTINE' && horseQuery.data.data.quarantineUntil && ` до ${dateOnly(horseQuery.data.data.quarantineUntil)}`}
    </Tag>
      {manageHealth && <Button onClick={() => setHealth(horseQuery.data!.data)}>Карантин / больничный / здорова</Button>}<Button onClick={() => setPassport(horseId)}>Ветпаспорт / печать</Button></Space>}
    {horseQuery.isError && scope === 'horse' && <Alert type="error" message="Не удалось загрузить статус здоровья" action={<Button onClick={() => void horseQuery.refetch()}>Повторить</Button>} />}
    <Space wrap>
      <Select aria-label="Тип ветзаписи" placeholder="Все типы" allowClear value={type} style={{ minWidth: 180 }} options={Object.entries(recordTypes).map(([value, label]) => ({ value, label }))} onChange={v => { setType(v); setPage(1) }} />
      <Select aria-label="Срок ветзаписи" placeholder="Все сроки" allowClear value={due} style={{ minWidth: 160 }}
        options={[{ value: 'overdue', label: 'Просрочено' }, { value: 'soon', label: 'Активные напоминания' }]} onChange={v => { setDue(v); setPage(1) }} />
      {scope === 'all' && <Select<string> options={selectProps.options} loading={selectProps.loading} aria-label="Лошадь в ветжурнале" placeholder="Все лошади" showSearch optionFilterProp="label" allowClear value={horseFilter} style={{ minWidth: 180 }} onSearch={selectProps.onSearch} onChange={v => { setHorseFilter(v); setPage(1) }} />}
      <DatePicker.RangePicker aria-label="Период проведения" locale={ruDatePicker} format="DD.MM.YYYY" value={range} onChange={r => { setRange(r); setPage(1) }} />
      {manage && <Button type="primary" onClick={() => setEditor('new')}>Добавить ветзапись</Button>}
    </Space>
    {deleteError && <Alert type="error" message="Не удалось удалить ветзапись" description={deleteError} />}
    <StableListState {...records} total={records.result?.total || 0} page={page} onPage={setPage} refresh={refresh}>
      {scope === 'horse' ? <Timeline items={records.result?.data.map(r => ({ children: <Space direction="vertical"><strong>{dateOnly(r.performedAt)}</strong>{procedure(r)}<span>Специалист: {r.specialist}</span><span>Следующий срок <DueTag record={r} /></span>{document(r)}{actions(r)}</Space> }))} /> : <ResponsiveTable<VetRecord> rowKey="id" dataSource={records.result?.data} pagination={false} scroll={{ x: 1100 }} columns={[
        { title: 'Дата проведения', key: 'date', render: (_, r) => dateOnly(r.performedAt) },
        { title: 'Лошадь', key: 'horse', render: (_, r) => <><Button type="link" onClick={() => setPassport(r.horseId)}>{r.horse.name}</Button>
          {r.horse.healthStatus === 'QUARANTINE' && <div><Tag className="crm-tag crm-tag--warning">
            Карантин{r.horse.quarantineUntil && ` до ${dateOnly(r.horse.quarantineUntil)}`}
          </Tag></div>}
        </> },
        { title: 'Процедура / препарат', key: 'title', render: (_, r) => procedure(r) },
        { title: 'Следующий срок', key: 'due', width: 216, render: (_, r) => <DueTag record={r} /> },
        { title: 'Специалист', dataIndex: 'specialist', width: 180 },
        { title: 'Документ', key: 'document', render: (_, r) => document(r) },
        { title: 'Действия', key: 'actions', width: 216, render: (_, r) => actions(r) },
      ]} />}
    </StableListState>
    {editor && <VetRecordForm horseId={horseId} record={editor === 'new' ? undefined : editor} onClose={() => setEditor(undefined)}
      onSaved={() => { setEditor(undefined); refresh(); window.dispatchEvent(new Event('horse-status-changed')) }} />}
    {health && <HealthEditor horse={health} onClose={() => setHealth(undefined)} onSaved={() => { setHealth(undefined); refresh() }} />}
    {passport && <VetPassport horseId={passport} onClose={() => setPassport(undefined)} />}
  </section>
}
