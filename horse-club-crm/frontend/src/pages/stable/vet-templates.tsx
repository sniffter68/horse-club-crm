import { useState } from 'react'
import { Alert, Button, Checkbox, Form, Input, InputNumber, List, Select, Space, Spin, Tag } from 'antd'
import { useRoleAccess } from '../../access'
import { isAdministrativeRole } from '../../administrativeRole'
import { API_URL, httpClient } from '../../httpClient'
import { isHorseUuid } from './horseId'
import { StableEntryModal } from './shared'
import { useStableList } from './useStableList'
import { recordTypes, vetSettings, type RecordType, type VetSettings } from './vet-record-types'

interface TemplateValues extends Omit<VetSettings, 'templateId'> {
  title: string
  type: RecordType
  archived?: boolean
}

export interface VetTemplate extends TemplateValues {
  id: string
}

export function VetTemplatePicker({ value, onChange, batch, current }: {
  value?: string | null; onChange: (template?: VetTemplate) => void; batch?: boolean; current?: string | null
}) {
  const query = useStableList<VetTemplate>('vet/templates')
  const options = (query.result?.data ?? [])
    .filter(template => (!template.archived || template.id === current) &&
      (!batch || template.type === 'VACCINATION' || template.type === 'DEWORMING'))
    .map(template => ({ value: template.id, label: template.title, template, disabled: template.archived }))
  return <>
    <Form.Item label="Шаблон процедуры">
      <Select aria-label="Шаблон процедуры" value={value ?? undefined} options={options} allowClear showSearch
        optionFilterProp="label" placeholder="Выберите шаблон" loading={query.loading}
        onChange={(_, option) => onChange(option && !Array.isArray(option) ? option.template : undefined)} />
    </Form.Item>
    {query.error && <Alert type="warning" message="Не удалось загрузить шаблоны" action={<Button onClick={query.refresh}>Повторить</Button>} />}
  </>
}

export function VetSettingsFields({ initial, onIntervalChange }: { initial?: VetSettings; onIntervalChange?: (days: number | null) => void }) {
  return <>
    <Form.Item name="intervalDays" label="Интервал повторения, дней" initialValue={initial?.intervalDays}
      rules={[{ type: 'integer', min: 1, max: 3650, message: 'Укажите целое число от 1 до 3650' }]}>
      <InputNumber min={1} max={3650} onChange={onIntervalChange} placeholder="Без повтора" />
    </Form.Item>
    <Form.Item name="autoSchedule" valuePropName="checked" initialValue={initial?.autoSchedule ?? true}>
      <Checkbox>Автоматически создать следующее назначение</Checkbox>
    </Form.Item>
    <Form.Item name="reminderDays" label="Напомнить за, дней" initialValue={initial?.reminderDays}
      rules={[{ type: 'integer', min: 0, max: 3650, message: 'Укажите целое число от 0 до 3650' }]}>
      <InputNumber min={0} max={3650} placeholder="Без раннего напоминания" style={{ width: '100%' }} />
    </Form.Item>
    <Form.Item name="quarantineDays" label="Карантин, дней" initialValue={initial?.quarantineDays}
      extra="После проведения процедуры доступная лошадь уйдёт на карантин. По истечении срока карантин снимется автоматически."
      rules={[{ type: 'integer', min: 1, max: 3650, message: 'Укажите целое число от 1 до 3650' }]}>
      <InputNumber min={1} max={3650} placeholder="Без карантина" />
    </Form.Item>
  </>
}

function TemplateEditor({ template, onClose, onSaved }: { template?: VetTemplate; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm<TemplateValues>()
  return <StableEntryModal variant="drawer" form={form} title={template ? 'Редактировать шаблон' : 'Новый шаблон'}
    submitLabel="Сохранить шаблон" successMessage="Шаблон сохранён" resources={[]} onClose={onClose} onSaved={onSaved}
    save={values => {
      const payload = { ...values, ...vetSettings(values) }
      if (!template) return httpClient.post(`${API_URL}/vet/templates`, payload)
      if (!isHorseUuid(template.id)) throw new Error('Некорректный идентификатор шаблона')
      return httpClient.patch(`${API_URL}/vet/templates/${template.id}`, payload)
    }}>
    <Form.Item label="Название шаблона" name="title" initialValue={template?.title} rules={[{ required: true, whitespace: true }, { max: 250 }]}>
      <Input maxLength={250} />
    </Form.Item>
    <Form.Item label="Тип процедуры" name="type" initialValue={template?.type} rules={[{ required: true }]}>
      <Select aria-label="Тип процедуры" options={Object.entries(recordTypes).map(([value, label]) => ({ value, label }))} />
    </Form.Item>
    <VetSettingsFields initial={template} />
    {template && <Form.Item name="archived" valuePropName="checked" initialValue={template.archived}>
      <Checkbox>Архивировать шаблон</Checkbox>
    </Form.Item>}
  </StableEntryModal>
}

export function VetTemplates() {
  const { permissions, role } = useRoleAccess()
  const canManage = permissions.healthWrite && (isAdministrativeRole(role) || role === 'MANAGER')
  const query = useStableList<VetTemplate>('vet/templates')
  const [editor, setEditor] = useState<VetTemplate | 'new'>()
  return <section aria-label="Шаблоны процедур" className="stable-section">
    {canManage && <Button type="primary" onClick={() => setEditor('new')}>Добавить шаблон</Button>}
    {query.loading ? <Spin aria-label="Загрузка шаблонов" /> : query.error
      ? <Alert type="error" message="Не удалось загрузить шаблоны" action={<Button onClick={query.refresh}>Повторить</Button>} />
      : <List dataSource={query.result?.data ?? []} rowKey="id" locale={{ emptyText: 'Шаблонов пока нет' }}
        renderItem={template => <List.Item><div className="stable-row">
          <Space wrap><strong>{template.title}</strong><Tag>{recordTypes[template.type]}</Tag>{template.archived && <Tag>В архиве</Tag>}</Space>
          <Space wrap>
            {template.intervalDays && <span>Повтор через {template.intervalDays} дн.</span>}
            {template.autoSchedule && template.reminderDays != null && <span>Напоминание за {template.reminderDays} дн.</span>}
            {template.autoSchedule === false && <span>Ручное планирование</span>}
            {template.quarantineDays && <Tag className="crm-tag crm-tag--warning">Карантин {template.quarantineDays} дн.</Tag>}
          </Space>
          {canManage && <Button size="small" onClick={() => setEditor(template)}>Редактировать</Button>}
        </div></List.Item>} />}
    {editor && <TemplateEditor template={editor === 'new' ? undefined : editor} onClose={() => setEditor(undefined)}
      onSaved={() => { setEditor(undefined); query.refresh() }} />}
  </section>
}
