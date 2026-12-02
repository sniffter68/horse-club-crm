import { ToggleSettingRow } from '../../components/ToggleSettingRow'
import { horseServiceSettings } from './serviceAvailability'
import { PublicationFields } from '../catalogs/PublicationFields'
import { CatalogForm, NumberField, TextField } from '../catalogs/shared'
import type { Horse, HorseValues } from '../catalogs/types'
import { useParams } from 'react-router-dom'
import { HorseIssues } from '../schedule/HorseIssues'
import { Form, InputNumber, Segmented, Select } from 'antd'
import { horseAnimalTypeLabels } from './animalType'
import { HorseSexSelect } from './HorseSexSelect'
import { ClientSelectWithCreate } from '../../components/ClientSelectWithCreate'
import { horseStatuses } from '../stable/types'
import { isUuid } from '../../uuid'

export function HorseForm({ action }: { action: 'create' | 'edit' }) {
  const { id } = useParams()
  return <CatalogForm<Horse, HorseValues> resource="horses" action={action}
    title={action === 'create' ? 'Новая лошадь' : 'Редактирование лошади'}
    defaults={{ animalType: 'HORSE', allowIndividual: true, allowGroup: true, allowWalk: true, allowSpecial: true, isPublic: true, order: 0, maxRiderWeight: 85, maxDailyMinutes: 240, minRestMinutes: 15, status: 'active', isUnavailable: false, ownerType: 'club' }}
    toPayload={({ isUnavailable, ...values }) => ({ ...values, isUnavailable: values.status ? values.status !== 'active' : isUnavailable, ownerId: values.ownerType === 'club' ? null : values.ownerId })}>
    <NumberField name="maxRiderWeight" label="Максимальный вес всадника, кг" min={1} max={1000} />
    <TextField name="name" label="Кличка" required />
    <Form.Item name="animalType" label="Тип животного" getValueProps={(value: HorseValues['animalType']) => ({ value: value ?? 'HORSE' })}>
      <Segmented name="animalType" aria-label="Тип животного" shape="round"
        options={Object.entries(horseAnimalTypeLabels).map(([value, label]) => ({ value, label }))} />
    </Form.Item>
    <Form.Item name="sex" label="Пол" normalize={value => value ?? null}><HorseSexSelect /></Form.Item>
    <Form.Item name="birthYear" label="Год рождения" normalize={value => value ?? null} rules={[{ type: 'integer', min: 1900, max: 2100, message: 'Укажите год от 1900 до 2100' }]}><InputNumber min={1900} max={2100} precision={0} /></Form.Item>
    <TextField name="breed" label="Порода" />
    <TextField name="coat" label="Масть" />
    <Form.Item name="status" label="Статус"><Select aria-label="Статус" options={Object.entries(horseStatuses).map(([value, label]) => ({ value, label }))} /></Form.Item>
    <Form.Item name="ownerType" label="Тип"><Select aria-label="Тип" options={[{ value: 'club', label: 'Клубная' }, { value: 'private', label: 'Постой' }]} /></Form.Item>
    <Form.Item noStyle shouldUpdate={(prev, next) => prev.ownerType !== next.ownerType}>{({ getFieldValue }) => getFieldValue('ownerType') === 'private' &&
      <Form.Item name="ownerId" label="Владелец" rules={[{ required: true, message: 'Выберите владельца' }, { validator: (_, value) => !value || isUuid(value) ? Promise.resolve() : Promise.reject(new Error('Выберите владельца из списка')) }]}><ClientSelectWithCreate aria-label="Владелец" /></Form.Item>}
    </Form.Item>
    <TextField name="riderLevel" label="Уровень всадника" max={100} />
    <TextField name="feedingNotes" label="Режим кормления" max={5000} multiline />
    <NumberField name="maxDailyMinutes" label="Суточный лимит нагрузки, мин" min={1} />
    <NumberField name="minRestMinutes" label="Минимальный отдых, мин" />
    {action === 'edit' && id && <HorseIssues horseId={id} readOnly />}
    <fieldset className="horse-service-settings">
      <legend>Доступность для занятий</legend>
      {horseServiceSettings.map(setting => <Form.Item key={setting.key} name={setting.key} valuePropName="checked">
        <ToggleSettingRow title={setting.title} description={setting.description} data-testid={`horse-${setting.key}`} />
      </Form.Item>)}
    </fieldset>
    <PublicationFields />
  </CatalogForm>
}
