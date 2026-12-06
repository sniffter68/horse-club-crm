import { useState } from 'react'
import { useCustom } from '@refinedev/core'
import { Alert, Button, Checkbox, Radio, Space } from 'antd'
import { API_URL } from '../../httpClient'
import { useRoleAccess } from '../../access'
import { dateOnly, dateTime } from '../cards/format'
import { feedingRows, sexes, zones, type MapStall } from '../stalls/mapTypes'
import { isHorseUuid } from './horseId'
import { vetTypes } from './types'
import { dopingLabels, dueLabels, healthStatuses, recordTypes, specialistRoles, vetPrintTitles, type SpecialistRole, type VetHorse, type VetPrintKind, type VetRecord } from './vet-record-types'
import './vet-print.css'

type LegacyEntry = { id: string; type: string; notes?: string }
type Passport = { horse: VetHorse & {
  sex?: keyof typeof sexes | null; stallNumber?: string | null; feedingNotes?: string | null;
  vetRecords: VetRecord[];
  vetEvents: (LegacyEntry & { eventDate: string; status: string; sourceVetRecordId?: string; sourceHealthLogId?: string })[];
  healthLogs: (LegacyEntry & { occurredAt: string })[];
}; generatedAt: string }

const fieldLabels = {
  identity: 'Порода, пол и год рождения',
  ownership: 'Тип владения',
  contacts: 'Контакты',
  vets: 'Ветеринарные врачи',
  farriers: 'Ковали',
  clinics: 'Клиники и лаборатории',
  health: 'Состояние здоровья',
  pause: 'Пауза в работе',
  medication: 'Препарат',
  doping: 'Допинг-статус',
  batch: 'Серия препарата',
  expiry: 'Срок годности',
  passportEntry: 'Отметка ветпаспорта',
  due: 'Следующий срок',
  notes: 'Примечания',
  cost: 'Стоимость',
  document: 'Ссылки на документы',
  legacy: 'Ранее внесённые процедуры',
  feeding: 'Рацион кормления',
}
type PrintField = keyof typeof fieldLabels
type PrintFields = ReadonlySet<PrintField>
const commonFields: PrintField[] = ['identity', 'ownership', 'contacts', 'vets', 'farriers', 'clinics', 'health', 'pause', 'medication', 'doping', 'batch', 'expiry', 'passportEntry', 'notes']
const fieldsByKind: Record<VetPrintKind, PrintField[]> = {
  stall: [...commonFields, 'feeding'],
  passport: [...commonFields, 'due', 'cost', 'document', 'legacy'],
}
const roleFields: Record<SpecialistRole, PrintField> = { VET: 'vets', FARRIER: 'farriers', CLINIC: 'clinics' }
const legacyTypes: Record<string, string> = { ...recordTypes, ...vetTypes, INSPECTION: 'Осмотр' }
const legacyStatuses: Record<string, string> = { scheduled: 'Запланировано', completed: 'Выполнено', overdue: 'Просрочено' }

function specialistRole(record: VetRecord): SpecialistRole {
  return record.catalogSpecialist?.role ?? (record.type === 'FARRIER' ? 'FARRIER' : 'VET')
}

function SpecialistDetails({ record, fields }: { record: VetRecord; fields: PrintFields }) {
  return <>{record.specialist || record.catalogSpecialist?.name}
    {fields.has('contacts') && <>
      {record.catalogSpecialist?.phone && <div>{record.catalogSpecialist.phone}</div>}
      {record.catalogSpecialist?.contactNote && <div className="vet-print-text">{record.catalogSpecialist.contactNote}</div>}
    </>}
  </>
}

function ProcedureDetails({ record, fields }: { record: VetRecord; fields: PrintFields }) {
  const medication = record.catalogMedication
  const name = medication?.name || record.medication
  return <>
    {fields.has('medication') && name && <div>Препарат: {name}</div>}
    {fields.has('doping') && name && <div>Допинг-статус: {dopingLabels[medication?.dopingStatus ?? 'CHECK']}</div>}
    {fields.has('batch') && record.batchNumber && <div>Серия: {record.batchNumber}</div>}
    {fields.has('expiry') && record.batchExpiresAt && <div>Годен до {dateOnly(record.batchExpiresAt)}</div>}
    {fields.has('pause') && record.workPauseUntil && <div>Пауза в работе до {dateTime(record.workPauseUntil)}</div>}
    {fields.has('passportEntry') && <div>{record.passportEntry ? 'Внесено в ветпаспорт' : 'Нет отметки в ветпаспорте'}</div>}
    {fields.has('cost') && record.cost != null && <div>{record.cost} ₽</div>}
    {fields.has('document') && record.documentUrl && <a href={record.documentUrl} target="_blank" rel="noopener noreferrer">Документ</a>}
  </>
}

function HorseStatus({ data, fields }: { data?: Passport; fields: PrintFields }) {
  if (!data) return null
  const { horse } = data
  const snapshot = Date.parse(data.generatedAt)
  const until = horse.vetRecords.map(record => record.workPauseUntil).filter((value): value is string => !!value && Date.parse(value) > snapshot)
    .reduce<string | undefined>((latest, value) => !latest || Date.parse(value) > Date.parse(latest) ? value : latest, undefined)
  return <>
    {fields.has('health') && horse.healthStatus && <p>Состояние: {healthStatuses[horse.healthStatus]}
      {horse.quarantineUntil && ` · Карантин до ${dateOnly(horse.quarantineUntil)}`}</p>}
    {fields.has('pause') && <p>{until ? `Пауза в работе до ${dateTime(until)}` : 'Активной паузы в работе нет'}</p>}
  </>
}

function PassportSheet({ data, fields }: { data: Passport; fields: PrintFields }) {
  const { horse } = data
  const records = horse.vetRecords
  const showSpecialists = Object.values(roleFields).some(field => fields.has(field))
  const events = horse.vetEvents.filter(event => !event.sourceVetRecordId && !event.sourceHealthLogId)
  return <>
    <h1>Ветеринарная карта: {horse.name}</h1>
    {fields.has('identity') && <p>{[horse.breed, horse.sex && sexes[horse.sex], horse.birthYear && `${horse.birthYear} г. р.`].filter(Boolean).join(' · ') || 'Сведения о лошади не указаны'}</p>}
    {fields.has('ownership') && horse.ownerType && <p>{horse.ownerType === 'private' ? 'Частная лошадь' : 'Лошадь клуба'}</p>}
    <HorseStatus data={data} fields={fields} />
    <p>Сформировано {dateOnly(data.generatedAt)} · Московское время</p>
    {records.length ? <table>
      <thead><tr><th scope="col">Дата</th><th scope="col">Процедура</th>{showSpecialists && <th scope="col">Специалист</th>}
        {fields.has('due') && <th scope="col">Следующий срок</th>}{fields.has('notes') && <th scope="col">Примечания</th>}</tr></thead>
      <tbody>{records.map(record => <tr key={record.id}>
        <td>{dateOnly(record.performedAt)}</td>
        <td><strong>{record.title}</strong><div>{recordTypes[record.type]}</div><ProcedureDetails record={record} fields={fields} /></td>
        {showSpecialists && <td>{fields.has(roleFields[specialistRole(record)]) && <SpecialistDetails record={record} fields={fields} />}</td>}
        {fields.has('due') && <td>{dateOnly(record.nextDueDate)}
          {record.nextDueDate && record.dueStatus && <div>{dueLabels[record.dueStatus].text}</div>}</td>}
        {fields.has('notes') && <td className="vet-print-text">{record.notes}</td>}
      </tr>)}</tbody>
    </table> : <p>Ветзаписей пока нет.</p>}
    {fields.has('legacy') && !!(events.length || horse.healthLogs.length) && <>
      <h2>Ранее внесённые процедуры и назначения</h2>
      {events.map(event => <p key={event.id}>{dateOnly(event.eventDate)} · {legacyTypes[event.type] ?? 'Процедура'} · {legacyStatuses[event.status] ?? 'Назначение'}{fields.has('notes') && event.notes && ` · ${event.notes}`}</p>)}
      {horse.healthLogs.map(log => <p key={log.id}>{dateOnly(log.occurredAt)} · {legacyTypes[log.type] ?? 'Процедура'}{fields.has('notes') && log.notes && ` · ${log.notes}`}</p>)}
    </>}
  </>
}

function StallSheet({ stall, data, fields }: { stall?: MapStall; data?: Passport; fields: PrintFields }) {
  const horse = data?.horse ?? stall?.horse
  const records = data?.horse.vetRecords ?? []
  const feeding = feedingRows(horse?.feedingNotes ?? null)
  const owner = stall?.horse?.owner
  const latest = records[0]
  return <>
    {stall ? <p>{zones[stall.zone]} · Денник № {stall.number ?? stall.name}</p>
      : data?.horse.stallNumber && <p>Денник № {data.horse.stallNumber}</p>}
    <h1>{horse?.name ?? 'Свободный денник'}</h1>
    {fields.has('identity') && horse && <p>{[data?.horse.breed, horse.sex && sexes[horse.sex], horse.birthYear && `${horse.birthYear} г. р.`].filter(Boolean).join(' · ')}</p>}
    {fields.has('ownership') && horse?.ownerType && <p>{horse.ownerType === 'private' ? 'Частный постой' : 'Клубная лошадь'}</p>}
    {fields.has('contacts') && owner && <p>Владелец: {owner.name || [owner.firstName, owner.lastName].filter(Boolean).join(' ')}
      {owner.phone && <><br />Контакт: {owner.phone}</>}</p>}
    <HorseStatus data={data} fields={fields} />
    {Object.entries(specialistRoles).map(([key, label]) => {
      const role = key as SpecialistRole
      if (!fields.has(roleFields[role])) return null
      const record = records.find(item => specialistRole(item) === role && (item.specialist || item.catalogSpecialist?.name))
      return record && <div key={role} className="vet-print-contact"><strong>{label}</strong><div><SpecialistDetails record={record} fields={fields} /></div></div>
    })}
    {latest && (['medication', 'doping', 'batch', 'expiry', 'passportEntry'] as const).some(field => fields.has(field)) && <section>
      <h2>Последняя ветзапись</h2>
      <p>{dateOnly(latest.performedAt)} · {latest.title}</p>
      <ProcedureDetails record={latest} fields={fields} />
    </section>}
    {fields.has('feeding') && <>
      <table><caption>Рацион кормления</caption><thead><tr><th scope="col">Время / корм</th><th scope="col">Рацион</th></tr></thead>
        <tbody>{feeding.rows.map(row => <tr key={row.label}><th scope="row">{row.label}</th><td className="vet-print-text">{row.value.trim() || 'Не указан'}</td></tr>)}</tbody></table>
      {feeding.rest && <p className="vet-print-text">{feeding.rest}</p>}
    </>}
    {fields.has('notes') && stall && <>
      <h2>Заметки для конюха</h2><p className="vet-print-text">{stall.notes || 'Нет заметок'}</p>
      {stall.warnings.map(warning => <p key={warning.neighborId}>{warning.message} · денник {warning.neighborNumber}</p>)}
    </>}
  </>
}

export function VetPrint({ kind, horseId, stall, allowExport = false }: {
  kind: VetPrintKind; horseId?: string | null; stall?: MapStall; allowExport?: boolean;
}) {
  const { permissions } = useRoleAccess()
  const validHorseId = isHorseUuid(horseId) ? horseId : undefined
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait')
  const [fields, setFields] = useState<PrintFields>(() => new Set(fieldsByKind[kind]))
  const { query } = useCustom<Passport>({ url: `${API_URL}/vet/horses/${validHorseId ?? ''}/passport`, method: 'get',
    errorNotification: false, queryOptions: { enabled: !!validHorseId && permissions.healthRead, retry: false } })
  const response = query.data?.data
  const data = permissions.healthRead && validHorseId && response?.horse ? response : undefined
  const ready = kind === 'passport' ? !!data : !!(stall || data)
  const exportJson = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `vet-passport-${validHorseId}.json`
    link.click()
    URL.revokeObjectURL(url)
  }
  return <>
    <div className="vet-print-controls">
      <fieldset><legend>Ориентация А4</legend>
        <Radio.Group name="vet-print-orientation" value={orientation} onChange={event => setOrientation(event.target.value)} options={[
          { value: 'portrait', label: 'Книжная' }, { value: 'landscape', label: 'Альбомная' },
        ]} />
      </fieldset>
      <fieldset><legend>Поля бланка</legend><div className="vet-print-options">
        {fieldsByKind[kind].map(field => <Checkbox key={field} checked={fields.has(field)} onChange={event => {
          const checked = event.target.checked
          setFields(current => {
            const next = new Set(current)
            if (checked) next.add(field)
            else next.delete(field)
            return next
          })
        }}>{fieldLabels[field]}</Checkbox>)}
      </div></fieldset>
      {query.isLoading && <p role="status">Загрузка веткарты…</p>}
      {query.isError && <Alert type="error" message="Не удалось загрузить веткарту" action={<Button onClick={() => void query.refetch()}>Повторить</Button>} />}
      <Space wrap>
        {allowExport && <Button disabled={!data || query.isFetching} onClick={exportJson}>Экспорт JSON</Button>}
        <Button type="primary" disabled={!ready || query.isLoading} onClick={() => window.print()}>{allowExport ? 'Печать веткарты' : 'Печать'}</Button>
      </Space>
    </div>
    {ready && <article aria-label={vetPrintTitles[kind]} className={`vet-print-root vet-print-${orientation} vet-print-${kind}`}>
      {kind === 'passport' && data ? <PassportSheet data={data} fields={fields} /> : <StallSheet stall={stall} data={data} fields={fields} />}
    </article>}
  </>
}
