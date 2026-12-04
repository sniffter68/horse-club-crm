import { useState } from 'react'
import { useSelect } from '@refinedev/antd'
import { Alert, DatePicker, Form, Input, InputNumber, Select } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import ruDatePicker from 'antd/es/date-picker/locale/ru_RU'
import { DateTime } from 'luxon'
import { API_URL, httpClient } from '../../httpClient'
import { toInstant } from '../schedule/time'
import { StableEntryModal } from './shared'
import { isHorseUuid } from './horseId'
import { recordIntervals, recordTypes, vetSettings, type RecordType, type VetRecord, type VetSettings } from './vet-record-types'
import { VetSettingsFields, VetTemplatePicker } from './vet-templates'

type Values = VetSettings & { horseId?: string; horseIds?: string[]; type: RecordType; title: string; performedAt: Dayjs; nextDueDate?: Dayjs | null; specialist: string; medication?: string; notes?: string; cost?: number | null; documentUrl?: string }
const instant = (d: Dayjs) => toInstant(`${d.format('YYYY-MM-DD')}T12:00`)
export function VetRecordForm({ horseId, record, onClose, onSaved }: { horseId?: string; record?: VetRecord; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm<Values>()
  const [manualDue, setManualDue] = useState(Boolean(record))
  const [batch, setBatch] = useState(false)
  const [templateId, setTemplateId] = useState(record?.templateId ?? null)
  const initialType = record?.type ?? 'FARRIER'
  const type: RecordType = Form.useWatch('type', form) || initialType
  const { selectProps } = useSelect({ resource: 'horses', optionLabel: 'name', optionValue: 'id', pagination: { pageSize: 100 }, queryOptions: { enabled: !horseId, retry: false } })
  const date = (s: string) => dayjs(DateTime.fromISO(s, { zone: 'Europe/Moscow' }).toISODate())
  const today = dayjs(DateTime.now().setZone('Europe/Moscow').toISODate())
  const initialInterval = record?.intervalDays ?? (record?.templateId ? null : recordIntervals[initialType])
  const setDue = (days: number | null | undefined, performed: Dayjs = form.getFieldValue('performedAt') ?? today) => {
    form.setFieldValue('nextDueDate', days ? performed.add(days, 'day') : null)
  }
  return <StableEntryModal variant="drawer" title={record ? 'Редактировать ветзапись' : 'Добавить ветеринарную запись'} form={form} submitLabel="Сохранить ветзапись" onClose={onClose} onSaved={onSaved}
    save={values => {
      const selectedHorseId = horseId || values.horseId
      if (batch ? !values.horseIds?.length || values.horseIds.some(id => !isHorseUuid(id)) : !isHorseUuid(selectedHorseId)) throw new Error('Выберите лошадь из списка')
      if (record && !isHorseUuid(record.id)) throw new Error('Некорректный идентификатор ветзаписи')
      if (templateId && !isHorseUuid(templateId)) throw new Error('Некорректный идентификатор шаблона')
      const { horseIds, performedAt, nextDueDate, ...fields } = values
      const performedInstant = record && performedAt.isSame(date(record.performedAt), 'day') ? record.performedAt
        : performedAt.isSame(today, 'day') ? new Date().toISOString() : instant(performedAt)
      const payload = { ...fields, ...vetSettings(fields), templateId, horseId: selectedHorseId, performedAt: performedInstant,
        nextDueDate: nextDueDate ? record?.nextDueDate && nextDueDate.isSame(date(record.nextDueDate), 'day')
          ? record.nextDueDate : instant(nextDueDate) : manualDue ? null : undefined,
        medication: values.medication || null, notes: values.notes || null, documentUrl: values.documentUrl || null, cost: values.cost ?? null }
      return record ? httpClient.patch(`${API_URL}/vet/records/${record.id}`, payload)
        : batch ? httpClient.post(`${API_URL}/vet/records/batch`, { ...payload, horseId: undefined, horseIds }) : httpClient.post(`${API_URL}/vet/records`, payload)
    }}>
    {(horseId || record) && <Form.Item hidden name="horseId" initialValue={horseId || record?.horseId}><Input /></Form.Item>}
    {!horseId && !record && <>
      <Form.Item label="Режим записи"><Select aria-label="Режим записи" value={batch ? 'batch' : 'single'} options={[{ value: 'single', label: 'Одна лошадь' }, { value: 'batch', label: 'Массовая вакцинация / глистогон' }]}
        onChange={value => {
          setBatch(value === 'batch')
          if (value === 'batch' && !['VACCINATION', 'DEWORMING'].includes(type)) {
            setTemplateId(null)
            form.setFieldsValue({ ...vetSettings(), type: 'VACCINATION', title: undefined, intervalDays: recordIntervals.VACCINATION })
            if (!manualDue) setDue(recordIntervals.VACCINATION)
          }
        }} /></Form.Item>
      <Form.Item name={batch ? 'horseIds' : 'horseId'} label={batch ? 'Лошади' : 'Лошадь'} rules={[{ required: true, message: 'Выберите лошадь' }]}>
        <Select {...selectProps} aria-label={batch ? 'Лошади' : 'Лошадь'} mode={batch ? 'multiple' : undefined} showSearch optionFilterProp="label" />
      </Form.Item>
    </>}
    <VetTemplatePicker value={templateId} current={record?.templateId} batch={batch} onChange={template => {
      setTemplateId(template?.id ?? null)
      const settings = template ? vetSettings(template) : { ...vetSettings(), intervalDays: recordIntervals[type] }
      form.setFieldsValue({ ...settings, ...(template ? { title: template.title, type: template.type } : {}) })
      setManualDue(false)
      setDue(settings.intervalDays)
    }} />
    <Form.Item name="type" label="Тип процедуры" initialValue={initialType} rules={[{ required: true }]}><Select aria-label="Тип процедуры" options={Object.entries(recordTypes).filter(([key]) => !batch || ['VACCINATION', 'DEWORMING'].includes(key)).map(([value, label]) => ({ value, label }))}
      onChange={(next: RecordType) => {
        if (templateId) return
        form.setFieldValue('intervalDays', recordIntervals[next] ?? null)
        if (!manualDue) setDue(recordIntervals[next])
      }} /></Form.Item>
    {type === 'CASTRATION' && <Alert type="info" showIcon role="status" message="После сохранения пол лошади в карточке будет автоматически изменён с жеребца на мерина" />}
    <Form.Item name="title" label="Название процедуры" initialValue={record?.title} rules={[{ required: true, whitespace: true, message: 'Укажите название процедуры' }, { max: 250 }]}><Input maxLength={250} /></Form.Item>
    <Form.Item name="performedAt" label="Дата проведения (Москва)" initialValue={record ? date(record.performedAt) : today} rules={[{ required: true, message: 'Укажите дату' }]}><DatePicker locale={ruDatePicker} format="DD.MM.YYYY" style={{ width: '100%' }} disabledDate={d => d.isAfter(today, 'day')}
      onChange={d => { if (d && !manualDue) setDue(form.getFieldValue('intervalDays'), d) }} /></Form.Item>
    <VetSettingsFields initial={{ ...record, intervalDays: initialInterval }} onIntervalChange={days => { setManualDue(false); setDue(days) }} />
    <Form.Item name="nextDueDate" label="Следующая процедура" initialValue={record?.nextDueDate ? date(record.nextDueDate) : record || !initialInterval ? null : today.add(initialInterval, 'day')}
      dependencies={['performedAt']} extra="Дату можно изменить вручную или очистить."
      rules={[({ getFieldValue }) => ({ validator: (_, next?: Dayjs | null) => {
        const performed: Dayjs | undefined = getFieldValue('performedAt')
        const unchanged = record?.nextDueDate && next?.isSame(date(record.nextDueDate), 'day') && performed?.isSame(date(record.performedAt), 'day')
        return next && performed && !unchanged && !next.isAfter(performed, 'day')
          ? Promise.reject(new Error('Укажите дату позже проведённой процедуры')) : Promise.resolve()
      } })]}>
      <DatePicker locale={ruDatePicker} format="DD.MM.YYYY" style={{ width: '100%' }} onChange={() => setManualDue(true)} />
    </Form.Item>
    <Form.Item name="specialist" label="Врач / коваль / лаборатория" initialValue={record?.specialist} rules={[{ required: true, whitespace: true, message: 'Укажите специалиста' }, { max: 200 }]}><Input maxLength={200} /></Form.Item>
    <Form.Item name="medication" label="Препарат, дозировка, серия" initialValue={record?.medication}><Input maxLength={1000} /></Form.Item>
    <Form.Item name="notes" label="Комментарий / ограничения нагрузки" initialValue={record?.notes}><Input.TextArea maxLength={10000} autoSize={{ minRows: 3, maxRows: 8 }} /></Form.Item>
    <Form.Item name="cost" label="Стоимость одной процедуры, ₽" initialValue={record?.cost == null ? null : Number(record.cost)}><InputNumber min={0} max={9999999999.99} precision={2} style={{ width: '100%' }} /></Form.Item>
    <Form.Item name="documentUrl" label="Ссылка на акт / скан" initialValue={record?.documentUrl} rules={[{ type: 'url', message: 'Укажите полную ссылку http:// или https://' }, { pattern: /^https?:\/\//i, message: 'Допустимы ссылки http:// и https://' }]}><Input maxLength={2000} /></Form.Item>
  </StableEntryModal>
}
