import { useState } from 'react'
import { useSelect } from '@refinedev/antd'
import { Alert, Checkbox, DatePicker, Form, Input, InputNumber, Select } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import ruDatePicker from 'antd/es/date-picker/locale/ru_RU'
import { DateTime } from 'luxon'
import { API_URL, httpClient } from '../../httpClient'
import { toInstant } from '../schedule/time'
import { StableEntryModal } from './shared'
import { isHorseUuid } from './horseId'
import { recordIntervals, recordTypes, vetSettings, type RecordType, type VetRecord, type VetSettings } from './vet-record-types'
import { VetSettingsFields, VetTemplatePicker } from './vet-templates'
import { VetCatalogPicker } from './vet-catalog'

type Values = VetSettings & {
  horseId?: string; horseIds?: string[]; type: RecordType; title: string; performedAt: Dayjs; nextDueDate?: Dayjs | null;
  specialist?: string; specialistId?: string | null; medication?: string; notes?: string; cost?: number | null; documentUrl?: string;
  procedureId?: string | null; medicationId?: string | null; batchNumber?: string | null;
  batchExpiresAt?: Dayjs | null; workPauseUntil?: Dayjs | null; passportEntry?: boolean;
}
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
  const dateTime = (s: string) => dayjs(DateTime.fromISO(s, { zone: 'Europe/Moscow' }).toFormat("yyyy-MM-dd'T'HH:mm:ss"))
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
      const { horseIds, performedAt, nextDueDate, batchExpiresAt, workPauseUntil, specialist, ...fields } = values
      if ([fields.procedureId, fields.medicationId, fields.specialistId].some(id => id != null && !isHorseUuid(id))) throw new Error('Выберите позицию из справочника')
      const performedInstant = record && performedAt.isSame(date(record.performedAt), 'day') ? record.performedAt
        : performedAt.isSame(today, 'day') ? new Date().toISOString() : instant(performedAt)
      const payload = { ...fields, ...vetSettings(fields), templateId, horseId: selectedHorseId, performedAt: performedInstant,
        ...(fields.procedureId || record?.procedureId || fields.specialistId ? { vetName: specialist?.trim() || null } : { specialist }),
        batchExpiresAt: batchExpiresAt ? batchExpiresAt.format('YYYY-MM-DD') : batchExpiresAt,
        workPauseUntil: form.isFieldTouched('workPauseUntil')
          ? workPauseUntil ? DateTime.fromISO(workPauseUntil.format('YYYY-MM-DDTHH:mm:ss'), { zone: 'Europe/Moscow' }).toUTC().toISO() : null
          : undefined,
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
    <Form.Item name="procedureId" label="Процедура из справочника" initialValue={record?.procedureId}>
      <VetCatalogPicker resource="vet/procedures" current={record?.procedure} onItem={item => {
        form.setFieldValue('title', item.name)
        if (item.recordType && !templateId) {
          form.setFieldsValue({ type: item.recordType, intervalDays: recordIntervals[item.recordType] ?? null })
          if (!manualDue) setDue(recordIntervals[item.recordType])
        }
      }} />
    </Form.Item>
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
    <Form.Item name="specialistId" label="Специалист из справочника" initialValue={record?.specialistId}>
      <VetCatalogPicker resource="vet-specialists" current={record?.catalogSpecialist} onItem={item => form.setFieldValue('specialist', item.name)} />
    </Form.Item>
    <Form.Item name="specialist" label="Врач / коваль / лаборатория" initialValue={record?.specialist || undefined} dependencies={['procedureId', 'specialistId']}
      rules={[({ getFieldValue }) => ({ required: !getFieldValue('procedureId') && !getFieldValue('specialistId'), whitespace: true, message: 'Укажите специалиста' }), { max: 200 }]}><Input maxLength={200} /></Form.Item>
    <Form.Item name="medicationId" label="Препарат из справочника" initialValue={record?.medicationId}>
      <VetCatalogPicker resource="vet/medications" current={record?.catalogMedication} />
    </Form.Item>
    <Form.Item name="medication" label="Препарат (свободный текст)" initialValue={record?.medication}><Input maxLength={1000} /></Form.Item>
    <Form.Item name="batchNumber" label="Серия препарата" initialValue={record?.batchNumber}><Input maxLength={250} /></Form.Item>
    <Form.Item name="batchExpiresAt" label="Срок годности" initialValue={record?.batchExpiresAt ? date(record.batchExpiresAt) : undefined}>
      <DatePicker locale={ruDatePicker} format="DD.MM.YYYY" style={{ width: '100%' }} />
    </Form.Item>
    <Form.Item name="workPauseUntil" label="Пауза в работе до (Москва)" extra="Если не менять дату, CRM рассчитает паузу по справочнику."
      initialValue={record?.workPauseUntil ? dateTime(record.workPauseUntil) : undefined}>
      <DatePicker locale={ruDatePicker} showTime={{ format: 'HH:mm' }} format="DD.MM.YYYY HH:mm" style={{ width: '100%' }} />
    </Form.Item>
    <Form.Item name="passportEntry" valuePropName="checked" initialValue={record?.passportEntry ?? false}><Checkbox>Внесено в ветпаспорт</Checkbox></Form.Item>
    <Form.Item name="notes" label="Комментарий / ограничения нагрузки" initialValue={record?.notes}><Input.TextArea maxLength={10000} autoSize={{ minRows: 3, maxRows: 8 }} /></Form.Item>
    <Form.Item name="cost" label="Стоимость одной процедуры, ₽" initialValue={record?.cost == null ? null : Number(record.cost)}><InputNumber min={0} max={9999999999.99} precision={2} style={{ width: '100%' }} /></Form.Item>
    <Form.Item name="documentUrl" label="Ссылка на акт / скан" initialValue={record?.documentUrl} rules={[{ type: 'url', message: 'Укажите полную ссылку http:// или https://' }, { pattern: /^https?:\/\//i, message: 'Допустимы ссылки http:// и https://' }]}><Input maxLength={2000} /></Form.Item>
  </StableEntryModal>
}
