import { useSelect } from '@refinedev/antd'
import { DatePicker, Form, Input, Select } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { DateTime } from 'luxon'
import type { Horse } from '../catalogs/types'
import { CatalogForm } from '../catalogs/shared'
import { CLUB_TIME_ZONE, toInstant } from '../schedule/time'
import { isHorseUuid } from '../stable/horseId'
import type { HorseHealthLog, HorseHealthLogValues, HealthLogType } from './types'

const typeOptions: Array<{ value: HealthLogType; label: string }> = [
  { value: 'VACCINATION', label: 'Вакцинация' },
  { value: 'FARRIER', label: 'Коваль' },
  { value: 'DEWORMING', label: 'Дегельминтизация' },
  { value: 'INSPECTION', label: 'Осмотр' },
]

function asMoscowDate(value: Dayjs | string) {
  return typeof value === 'string' ? dayjs(DateTime.fromISO(value, { zone: CLUB_TIME_ZONE }).toFormat("yyyy-MM-dd'T'HH:mm:ss")) : value
}

function dateValue(value?: Dayjs | string | null) {
  return { value: value ? asMoscowDate(value) : undefined }
}

function toPayload(values: HorseHealthLogValues): HorseHealthLogValues {
  const toMoscowInstant = (value: Dayjs | string) => typeof value === 'string' ? value : toInstant(value.format('YYYY-MM-DDTHH:mm:ss'))
  return {
    ...values,
    occurredAt: toMoscowInstant(values.occurredAt),
    nextDueAt: values.nextDueAt ? toMoscowInstant(values.nextDueAt) : null,
    notes: values.notes?.trim() || null,
  }
}

export function HorseHealthLogForm({ action }: { action: 'create' | 'edit' }) {
  const { selectProps: horseSelectProps } = useSelect<Horse>({
    resource: 'horses',
    optionLabel: horse => horse.name,
    optionValue: horse => horse.id,
    pagination: { mode: 'off' },
  })

  return <CatalogForm<HorseHealthLog, HorseHealthLogValues>
    resource="horse-health-logs"
    action={action}
    title={action === 'create' ? 'Новая запись журнала здоровья' : 'Редактирование записи журнала здоровья'}
    defaults={{ type: 'INSPECTION', occurredAt: DateTime.now().toISO() }}
    toPayload={toPayload}
  >
    <Form.Item name="horseId" label="Лошадь" rules={[{ validator: (_, value: unknown) => isHorseUuid(value)
      ? Promise.resolve() : Promise.reject(new Error('Выберите лошадь из списка')) }]}>
      <Select {...horseSelectProps} showSearch optionFilterProp="label" placeholder="Выберите лошадь" />
    </Form.Item>
    <Form.Item name="type" label="Тип события" rules={[{ required: true, message: 'Выберите тип события' }]}>
      <Select options={typeOptions} />
    </Form.Item>
    <Form.Item name="occurredAt" label="Дата события (Москва)" getValueProps={dateValue}
      rules={[{ required: true, message: 'Укажите дату события' }]}>
      <DatePicker showTime format="DD.MM.YYYY HH:mm" style={{ width: '100%' }} />
    </Form.Item>
    <Form.Item name="nextDueAt" label="Следующая дата (Москва)" getValueProps={dateValue} dependencies={['occurredAt']}
      extra="Если указать дату, назначение появится в ветеринарном календаре."
      rules={[({ getFieldValue }) => ({ validator: (_, next: Dayjs | string | null | undefined) => {
        const occurred: Dayjs | string | undefined = getFieldValue('occurredAt')
        return next && occurred && !asMoscowDate(next).isAfter(asMoscowDate(occurred))
          ? Promise.reject(new Error('Укажите дату позже проведённой процедуры')) : Promise.resolve()
      } })]}>
      <DatePicker showTime format="DD.MM.YYYY HH:mm" allowClear style={{ width: '100%' }} />
    </Form.Item>
    <Form.Item name="notes" label="Заметки" rules={[{ max: 2000, message: 'Не более 2000 символов' }]}>
      <Input.TextArea rows={5} maxLength={2000} showCount />
    </Form.Item>
  </CatalogForm>
}
