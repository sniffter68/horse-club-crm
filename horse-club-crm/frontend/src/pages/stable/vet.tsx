import { useState } from 'react'
import { useSelect } from '@refinedev/antd'
import { useSearchParams } from 'react-router-dom'
import { Alert, Button, DatePicker, Form, Input, List, Select, Space, Tabs, Tag, Typography } from 'antd'
import { ClubIcon } from '../../components/ClubIcon'
import dayjs, { type Dayjs } from 'dayjs'
import 'dayjs/locale/ru'
import ruDatePicker from 'antd/es/date-picker/locale/ru_RU'
import { DateTime } from 'luxon'
import { API_URL, httpClient } from '../../httpClient'
import { dateOnly } from '../cards/format'
import { useRoleAccess } from '../../access'
import type { Horse } from '../catalogs/types'
import { CLUB_TIME_ZONE, toInstant } from '../schedule/time'
import { StableEntryModal, StableListState } from './shared'
import { useStableList } from './useStableList'
import { stablePagination } from './pagination'
import { isHorseUuid } from './horseId'
import { vetEventLabels, vetTypeForApi, vetTypes, type VetEvent, type VetType } from './types'
import { VetRecordsJournal } from './vet-records'
import { healthStatuses, vetSettings, type RecordType, type VetSettings } from './vet-record-types'
import { VetSettingsFields, VetTemplatePicker, VetTemplates } from './vet-templates'

const typeOptions = Object.entries(vetTypes).map(([value, label]) => ({ value, label }))
type VetValues = VetSettings & { horseId: string; type: VetType; eventDate: Dayjs; nextDueDate?: Dayjs | null; status: 'scheduled' | 'completed'; performedBy?: string; notes?: string }
const eventTypes = {
  VACCINATION: 'vaccination', DEWORMING: 'deworming', FARRIER: 'shoeing', EXAMINATION: 'vet_check', DENTAL: 'dentist',
  CASTRATION: 'CASTRATION', TEETH_FLOATING: 'TEETH_FLOATING', BLOOD_TEST: 'BLOOD_TEST', TREATMENT: 'TREATMENT',
} as const satisfies Record<RecordType, VetType>
const instant = (date: Dayjs) => toInstant(`${date.format('YYYY-MM-DD')}T12:00`)

export function VetEntry({ variant = 'modal', horseId, event, onClose, onSaved }: { variant?: 'modal' | 'drawer'; horseId?: string; event?: VetEvent; onClose: () => void; onSaved: () => void }) {
  const { canWriteVetRecords } = useRoleAccess()
  const [form] = Form.useForm<VetValues>()
  const selectedType = Form.useWatch('type', form)
  const selectedStatus = Form.useWatch('status', form)
  const nextDate = Form.useWatch('nextDueDate', form)
  const { selectProps } = useSelect<Horse>({ resource: 'horses', optionLabel: 'name', optionValue: 'id', pagination: { pageSize: 100 },
    queryOptions: { enabled: !horseId && !event, retry: false } })
  const today = dayjs(DateTime.now().setZone(CLUB_TIME_ZONE).toISODate())
  const recordAppointment = event?.source === 'record' || Boolean(event?.templateId)
  const plannedNext = event?.nextDueDate ? dayjs(DateTime.fromISO(event.nextDueDate, { zone: CLUB_TIME_ZONE }).toISODate()) : undefined
  const initialNext = plannedNext?.isAfter(today, 'day') ? plannedNext : undefined
  const [nextEdited, setNextEdited] = useState(false)
  const [templateId, setTemplateId] = useState<string | null>(null)
  const requiresRecordWrite = Boolean(recordAppointment || templateId && selectedStatus === 'completed')
  const setDue = (days: number | null | undefined, date: Dayjs = event ? today : form.getFieldValue('eventDate') ?? today) => {
    form.setFieldValue('nextDueDate', days ? date.add(days, 'day') : null)
  }
  return <StableEntryModal variant={variant} title={event ? `Выполнить: ${event.title ?? vetTypes[event.type]} · ${event.horse.name}` : 'Новая вет-процедура'} form={form}
    submitLabel={event ? 'Отметить выполнение' : 'Сохранить процедуру'} onClose={onClose} onSaved={onSaved}
    submitDisabled={requiresRecordWrite && !canWriteVetRecords}
    save={values => {
      if (event ? !isHorseUuid(event.id) : !isHorseUuid(horseId || values.horseId)) throw new Error('Проверьте выбранную лошадь или назначение')
      if (templateId && !isHorseUuid(templateId)) throw new Error('Некорректный идентификатор шаблона')
      const { intervalDays } = values
      const details = {
        ...vetSettings(values),
        intervalDays,
        nextDueDate: nextEdited ? values.nextDueDate ? instant(values.nextDueDate) : null : undefined,
        performedBy: values.performedBy, notes: values.notes,
      }
      return event ? httpClient.patch(`${API_URL}/vet/events/${event.id}/complete`, details)
        : httpClient.post(`${API_URL}/vet/events`, { ...details, templateId, horseId: horseId || values.horseId, type: vetTypeForApi(values.type),
          eventDate: values.status === 'completed' && values.eventDate.isSame(today, 'day') ? new Date().toISOString() : instant(values.eventDate), status: values.status })
    }}>
    {requiresRecordWrite && !canWriteVetRecords && <Alert type="info" message="Выполнение может записать администратор или ветеринар." />}
    {event ? <Typography.Paragraph>Назначено на {dateOnly(event.eventDate)}. Выполнение будет записано сегодняшней датой.
      {recordAppointment && ' Результат появится в ветжурнале.'}</Typography.Paragraph> : <>
      {!horseId && <Form.Item name="horseId" label="Лошадь" rules={[{ required: true, message: 'Выберите лошадь' }]}><Select {...selectProps} showSearch optionFilterProp="label" /></Form.Item>}
      <VetTemplatePicker value={templateId} onChange={template => {
        setTemplateId(template?.id ?? null)
        const settings = vetSettings(template)
        form.setFieldsValue({ ...settings, ...(template ? { type: eventTypes[template.type] } : {}) })
        setNextEdited(false)
        setDue(settings.intervalDays)
      }} />
      <Form.Item name="type" label="Процедура" initialValue="shoeing" rules={[{ required: true, message: 'Выберите процедуру' },
        { type: 'enum', enum: Object.keys(vetTypes), message: 'Выберите процедуру из списка' }]}><Select aria-label="Процедура" options={typeOptions} virtual={false} /></Form.Item>
      <Form.Item name="status" label="Состояние" initialValue="scheduled"><Select options={[{ value: 'scheduled', label: 'Запланирована' }, { value: 'completed', label: 'Уже выполнена' }]} /></Form.Item>
      <Form.Item name="eventDate" label="Дата процедуры (Москва)" initialValue={today} rules={[{ required: true, message: 'Укажите дату' }]}>
        <DatePicker locale={ruDatePicker} format="DD.MM.YYYY" style={{ width: '100%' }} disabledDate={date => selectedStatus === 'completed' && date.isAfter(today, 'day')}
          onChange={date => { if (date && !nextEdited) setDue(form.getFieldValue('intervalDays'), date) }} />
      </Form.Item>
    </>}
    {(event?.type === 'CASTRATION' || selectedType === 'CASTRATION' && selectedStatus === 'completed') && <Alert type="info" showIcon role="status" message="После сохранения пол лошади в карточке будет автоматически изменён с жеребца на мерина" />}
    <VetSettingsFields initial={event} onIntervalChange={days => { setNextEdited(Boolean(event)); setDue(days) }} />
    <Form.Item name="nextDueDate" label="Следующая процедура (необязательно)" initialValue={initialNext ?? (!event?.skipNextDate && event?.intervalDays ? today.add(event.intervalDays, 'day') : undefined)} dependencies={['eventDate']}
      rules={[({ getFieldValue }) => ({ validator: (_, due?: Dayjs | null) => {
        const date: Dayjs | undefined = event ? today : getFieldValue('eventDate')
        return due && date && !due.isAfter(date, 'day') ? Promise.reject(new Error('Укажите дату позже даты процедуры')) : Promise.resolve()
      } })]}>
      <DatePicker locale={ruDatePicker} format="DD.MM.YYYY" style={{ width: '100%' }} onChange={() => setNextEdited(true)} />
    </Form.Item>
    {recordAppointment && !nextEdited && !nextDate && !event?.skipNextDate && <Typography.Paragraph type="secondary">Если у процедуры есть стандартный интервал, дата рассчитается автоматически. <Button type="link" onClick={() => setNextEdited(true)}>Без следующей даты</Button></Typography.Paragraph>}
    {recordAppointment && !nextDate && (nextEdited || event?.skipNextDate) && <Typography.Paragraph type="secondary">Следующее назначение не будет создано.</Typography.Paragraph>}
    <Form.Item name="performedBy" label="Ветеринар / коваль" initialValue={event?.performedBy} rules={[{ required: recordAppointment || Boolean(templateId && selectedStatus === 'completed'), whitespace: true, message: 'Укажите специалиста' }, { max: 200 }]}><Input maxLength={200} /></Form.Item>
    <Form.Item name="notes" label="Комментарий" initialValue={event?.notes} rules={[{ max: 2000 }]}><Input.TextArea autoSize={{ minRows: 3, maxRows: 8 }} maxLength={2000} /></Form.Item>
  </StableEntryModal>
}

function VetAppointments({ horseId, scope = 'horse' }: { horseId?: string; scope?: 'horse' | 'all' }) {
  const horseScoped = scope === 'horse'
  const validHorseId = isHorseUuid(horseId)
  const { permissions, canWriteVetRecords } = useRoleAccess()
  const canManage = permissions.healthWrite
  const [search, setSearch] = useSearchParams()
  const [horsePage, setHorsePage] = useState(1)
  const [horseType, setHorseType] = useState<VetType>()
  const [horseFilter, setHorseFilter] = useState<string>()
  const { selectProps } = useSelect<Horse>({ resource: 'horses', optionLabel: 'name', optionValue: 'id', pagination: { pageSize: 100 },
    queryOptions: { enabled: !horseScoped && permissions.healthRead, retry: false } })
  const [showHistory, setShowHistory] = useState(false)
  const [horseStatus, setHorseStatus] = useState<string>('all')
  const status = horseScoped ? horseStatus : search.get('eventStatus') || 'all'
  const [editor, setEditor] = useState<VetEvent | 'new'>()
  const type = horseScoped ? horseType : (search.get('type') && search.get('type')! in vetTypes ? search.get('type') as VetType : undefined)
  const { page, offset, limit } = stablePagination(horseScoped ? horsePage : search.get('page'))
  const setPage = (next: number) => {
    const safePage = stablePagination(next).page
    if (horseScoped) setHorsePage(safePage)
    else setSearch(previous => { previous.set('page', String(safePage)); return previous })
  }
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) })
  if (horseScoped && validHorseId) params.set('horseId', horseId)
  if (!horseScoped && isHorseUuid(horseFilter)) params.set('horseId', horseFilter)
  if (type) params.set('type', type)
  if (['overdue', 'scheduled', 'completed'].includes(status)) params.set('status', status)
  if (status === 'soon') { params.set('status', 'scheduled'); params.set('withinDays', '14') }
  const query = useStableList<VetEvent>(`vet/${horseScoped || showHistory || status !== 'all' ? 'events' : 'upcoming'}?${params}`, {
    enabled: permissions.healthRead && (!horseScoped || validHorseId), horseIdRequired: horseScoped,
  })
  if (!permissions.healthRead) return <Alert type="info" showIcon message="Просмотр журнала здоровья недоступен вашей роли" />
  if (horseScoped && !validHorseId) return <section aria-label="Здоровье и ковка" className="stable-section">
    <Alert type="info" showIcon message="Журнал здоровья недоступен" description="Дождитесь загрузки карточки лошади. Если журнал не появился, обновите карточку: требуется корректный идентификатор лошади." />
  </section>
  return <section aria-label="Здоровье и ковка" className="stable-section">
    <Space wrap>
      {!horseScoped && <Select<string> options={selectProps.options} loading={selectProps.loading} onSearch={selectProps.onSearch}
        aria-label="Лошадь в календаре" placeholder="Все лошади" showSearch optionFilterProp="label" allowClear
        value={horseFilter} style={{ minWidth: 160 }} onChange={(value: string | undefined) => { setHorseFilter(value); setPage(1) }} />}
      <Select aria-label="Тип процедуры" placeholder="Все процедуры" allowClear value={type} style={{ minWidth: 160 }} options={typeOptions}
        onChange={(next: VetType | undefined) => {
          if (horseScoped) { setHorseType(next); setHorsePage(1) }
          else setSearch(previous => { if (next) previous.set('type', next); else previous.delete('type'); previous.delete('page'); return previous })
        }} />
      <Select aria-label="Статус ветпроцедур" value={status} style={{ minWidth: 160 }}
        options={[{ value: 'all', label: 'Все статусы' }, { value: 'overdue', label: 'Просрочено' }, { value: 'soon', label: '14 дней и напоминания' },
          { value: 'scheduled', label: 'Все запланированные' }, { value: 'completed', label: 'Выполнено' }]}
        onChange={(value: string) => {
          if (horseScoped) { setHorseStatus(value); setHorsePage(1) }
          else setSearch(previous => { if (value === 'all') previous.delete('eventStatus'); else previous.set('eventStatus', value); previous.delete('page'); return previous })
        }} />
      {!horseScoped && status === 'all' && <Select aria-label="Период веткалендаря" value={showHistory ? 'history' : 'upcoming'} style={{ minWidth: 190 }}
        options={[{ value: 'upcoming', label: 'Просрочено, 14 дней и напоминания' }, { value: 'history', label: 'Все процедуры' }]}
        onChange={value => { setShowHistory(value === 'history'); setPage(1) }} />}
      {canManage && <Button type="primary" onClick={() => setEditor('new')}>Добавить процедуру</Button>}
    </Space>
    <StableListState {...query} total={query.result?.total ?? 0} page={page} onPage={setPage}>
      <List dataSource={query.result?.data} renderItem={event => {
        const days = DateTime.fromISO(event.eventDate, { zone: CLUB_TIME_ZONE }).startOf('day')
          .diff(DateTime.now().setZone(CLUB_TIME_ZONE).startOf('day'), 'days').days
        const soon = event.status === 'scheduled' && days >= 0 && days <= 14
        return <List.Item><div className="stable-row">
        <Space wrap><strong>{event.horse.name}</strong><Tag>{vetTypes[event.type]}</Tag><span className="data-mono">{dateOnly(event.eventDate)}</span>
          <Tag className={`crm-tag crm-tag--${event.status === 'overdue' ? 'danger' : soon ? 'warning' : 'success'}`}>{vetEventLabels[event.status]}</Tag>
          {soon && <Tag className="crm-tag crm-tag--warning">{days === 0 ? 'Сегодня' : 'В ближайшие 14 дней'}</Tag>}
          {event.horse.healthStatus && event.horse.healthStatus !== 'HEALTHY' && <Tag className="crm-tag crm-tag--danger">{healthStatuses[event.horse.healthStatus]}
            {event.horse.healthStatus === 'QUARANTINE' && event.horse.quarantineUntil && ` до ${dateOnly(event.horse.quarantineUntil)}`}</Tag>}
          {event.status === 'scheduled' && event.reminderAt && <Tag className="crm-tag crm-tag--warning">
            {event.reminderActive ? 'Напоминание о процедуре' : `Напоминание с ${dateOnly(event.reminderAt)}`}
          </Tag>}
        </Space>
        {event.title && <strong>{event.title}</strong>}
        <div>{event.source === 'record' ? 'Из ветжурнала' : event.source === 'healthLog' ? 'Из журнала здоровья' : 'Назначение календаря'}</div>
        {event.performedBy && <div>Ветеринар / коваль: {event.performedBy}</div>}
        {event.notes && <div>{event.notes}</div>}
        {event.followup ? <div>Следующая: {dateOnly(event.followup.eventDate)} · {vetEventLabels[event.followup.status]}</div>
          : event.status !== 'completed' && event.nextDueDate && <div>После выполнения: {dateOnly(event.nextDueDate)}</div>}
        {canManage && event.status !== 'completed' && (canWriteVetRecords || event.source !== 'record' && !event.templateId) && <Button size="small" onClick={() => setEditor(event)}>Отметить выполнение</Button>}
      </div></List.Item> }} />
    </StableListState>
    {editor && <VetEntry variant="drawer" horseId={horseId} event={editor === 'new' ? undefined : editor} onClose={() => setEditor(undefined)}
      onSaved={() => { setEditor(undefined); query.refresh(); window.dispatchEvent(new Event('horse-status-changed')) }} />}
  </section>
}

export function VetCalendarPage() {
  return <div className="stable-dashboard"><Typography.Title level={2}><ClubIcon name="activity" /> Ветеринарный журнал</Typography.Title>
    <Typography.Paragraph>Ближайшие процедуры и просроченные назначения по всей конюшне.</Typography.Paragraph><VetJournal scope="all" /></div>
}

export function VetJournal(props: { horseId?: string; scope?: 'horse' | 'all' }) {
  const { permissions } = useRoleAccess()
  return <Tabs destroyOnHidden items={[
    { key: 'records', icon: <ClubIcon name="activity" />, label: 'Ветзаписи и паспорт', children: <VetRecordsJournal {...props} /> },
    { key: 'calendar', icon: <ClubIcon name="calendar" />, label: 'Календарь назначений', children: <VetAppointments {...props} /> },
    ...(props.scope === 'all' && permissions.healthRead ? [{ key: 'templates', label: 'Шаблоны процедур', children: <VetTemplates /> }] : []),
  ]} />
}
