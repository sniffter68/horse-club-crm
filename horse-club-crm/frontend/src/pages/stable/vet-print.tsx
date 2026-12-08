import { useEffect, useRef, useState } from 'react'
import { Alert, Button, Checkbox, QRCode, Radio, Space } from 'antd'
import { useRoleAccess } from '../../access'
import { isAdministrativeRole } from '../../administrativeRole'
import { usePermissions } from '../../modulePermissions'
import { dateOnly, dateTime } from '../cards/format'
import { feedingRows, sexes, zones, type MapStall } from '../stalls/mapTypes'
import { isHorseUuid } from './horseId'
import { horseStatuses, vetTypes } from './types'
import { activeWorkPause, usePrintOwnerContacts, usePrintPassports, useStallSignLogo, type Passport, type PrintOwner } from './vet-print-data'
import { defaultPrintFields, fieldLabels, fieldsByKind, type PrintField, type PrintFields, type StallPrintLayout } from './vet-print-settings'
import { ClubStallSign } from './stall-sign-template'
import { dopingLabels, dueLabels, healthStatuses, recordTypes, specialistRoles, vetPrintTitles, type SpecialistRole, type VetPrintKind, type VetRecord } from './vet-record-types'
import './vet-print.css'

const roleFields: Record<SpecialistRole, PrintField> = { VET: 'vets', FARRIER: 'farriers', CLINIC: 'clinics' }
const legacyTypes: Record<string, string> = { ...recordTypes, ...vetTypes, INSPECTION: 'Осмотр' }
const legacyStatuses: Record<string, string> = { scheduled: 'Запланировано', completed: 'Выполнено', overdue: 'Просрочено' }
const preventionTypes = new Set<VetRecord['type']>(['VACCINATION', 'DEWORMING', 'BLOOD_TEST', 'EXAMINATION', 'DENTAL', 'TEETH_FLOATING'])

function nextDue(record: VetRecord) {
  return record.nextDueAt ?? record.nextDueDate
}

function HorseHeading({ title, horseId, fields }: { title: string; horseId?: string; fields: PrintFields }) {
  const url = isHorseUuid(horseId) ? `${window.location.origin}/horses?horseId=${horseId}` : undefined
  return <header className="vet-print-heading">
    <h1>{title}</h1>
    {url && fields.has('qr') && <a href={url} aria-label="Карточка лошади в CRM" className="vet-print-qr">
      <QRCode type="svg" value={url} size={88} errorLevel="M" bordered={false}
        color="#000000" bgColor="#ffffff" style={{ padding: 0 }} />
    </a>}
  </header>
}

function HorseIdentifiers({ horse }: { horse: Passport['horse'] }) {
  return <p>Чип: {horse.microchipNumber || 'Не указан'} · Номер паспорта: {horse.passportNumber || 'Не указан'}</p>
}

function OwnerContact({ data, owner }: { data?: Passport; owner?: PrintOwner | null }) {
  const name = owner?.name || [owner?.firstName, owner?.lastName].filter(Boolean).join(' ')
  return <div className="vet-print-contact">
    <div>Владелец: {name || 'Не указан'}</div>
    <div>Телефон владельца: {owner?.phone || 'Не указан'}</div>
    <div>Экстренный контакт: {data?.horse.emergencyContact || 'Не указан'}</div>
  </div>
}

function RecentSpecialists({ records, fields }: { records: VetRecord[]; fields: PrintFields }) {
  return <>{Object.entries(specialistRoles).map(([key, label]) => {
    const role = key as SpecialistRole
    if (!fields.has(roleFields[role])) return null
    const record = records.find(item => item.catalogSpecialist?.role === role)
      ?? records.find(item => specialistRole(item) === role && item.specialist)
    return <div key={role} className="vet-print-contact"><strong>{label}</strong>
      <div>{record ? <SpecialistDetails record={record} fields={fields} /> : 'Не указан'}</div>
    </div>
  })}</>
}

function specialistRole(record: VetRecord): SpecialistRole {
  return record.catalogSpecialist?.role ?? (record.type === 'FARRIER' ? 'FARRIER' : 'VET')
}

function SpecialistDetails({ record, fields }: { record: VetRecord; fields: PrintFields }) {
  return <>{record.catalogSpecialist?.name || record.specialist}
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
  const [now, setNow] = useState(Date.now)
  const until = data && activeWorkPause(data.horse.vetRecords, now)
  useEffect(() => {
    if (!until) return
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(2147483647, Math.max(0, Date.parse(until) - Date.now())))
    return () => window.clearTimeout(timer)
  }, [until, now])
  if (!data) return null
  const { horse } = data
  const unavailable = until || horse.isUnavailable || (horse.status && horse.status !== 'active')
    || (horse.healthStatus && horse.healthStatus !== 'HEALTHY')
  return <>
    {fields.has('health') && horse.healthStatus && <p>Состояние: {healthStatuses[horse.healthStatus]}
      {horse.quarantineUntil && ` · Карантин до ${dateOnly(horse.quarantineUntil)}`}</p>}
    {fields.has('health') && <p>Допуск к работе: {unavailable ? 'Закрыт' : horse.healthStatus ? 'Открыт' : 'Не указан'}
      {horse.status && horse.status in horseStatuses && ` · ${horseStatuses[horse.status as keyof typeof horseStatuses]}`}
      {horse.unavailableReason && ` · ${horse.unavailableReason}`}</p>}
    {fields.has('pause') && (until
      ? <p className="vet-print-pause">Пауза в работе до <strong>{dateTime(until)}</strong></p>
      : <p>Активной паузы в работе нет</p>)}
  </>
}

const journalFields = ['batch', 'expiry', 'passportEntry', 'due', 'notes'] as const

function JournalHeader({ fields, showSpecialists }: { fields: PrintFields; showSpecialists: boolean }) {
  return <thead><tr><th scope="col">Дата</th><th scope="col">Процедура</th>
    {showSpecialists && <th scope="col">Специалист</th>}
    {journalFields.filter(field => fields.has(field)).map(field => <th scope="col" key={field}>{fieldLabels[field]}</th>)}
  </tr></thead>
}

function PassportSheet({ data, fields, owner }: { data: Passport; fields: PrintFields; owner?: PrintOwner | null }) {
  const { horse } = data
  const records = horse.vetRecords
  const planned = records.filter(record => preventionTypes.has(record.type) && nextDue(record)
    && record.dueStatus !== 'completed' && record.dueStatus !== 'superseded')
  const showSpecialists = Object.values(roleFields).some(field => fields.has(field))
  const events = horse.vetEvents.filter(event => !event.sourceVetRecordId && !event.sourceHealthLogId)
  const procedureFields = new Set([...fields].filter(field => field !== 'batch' && field !== 'expiry' && field !== 'passportEntry'))
  const dopingRecords = records.filter(record => record.catalogMedication?.name || record.medication)
  return <>
    <HorseHeading title={`Ветеринарная карта: ${horse.name}`} horseId={horse.id} fields={fields} />
    {fields.has('identity') && <p>{[horse.breed, horse.sex && sexes[horse.sex], horse.birthYear && `${horse.birthYear} г. р.`].filter(Boolean).join(' · ') || 'Сведения о лошади не указаны'}</p>}
    {fields.has('passport') && <HorseIdentifiers horse={horse} />}
    {fields.has('ownership') && horse.ownerType && <p>{horse.ownerType === 'private' ? 'Частная лошадь' : 'Лошадь клуба'}</p>}
    <HorseStatus data={data} fields={fields} />
    {fields.has('chronic') && <p className="vet-print-text">Хронические особенности: {horse.chronicNotes || 'Не указаны'}</p>}
    {fields.has('contacts') && <OwnerContact data={data} owner={owner} />}
    <RecentSpecialists records={records} fields={fields} />
    <p>Сформировано {dateOnly(data.generatedAt)} · Московское время</p>
    {fields.has('prevention') && <section>
      <h2>Профилактика и исследования</h2>
      {planned.length ? <ul>{planned.map(record => <li key={record.id}>{record.title}
        {fields.has('due') && ` · ${dateOnly(nextDue(record))}`}</li>)}</ul> : <p>Плановых процедур нет.</p>}
    </section>}
    {fields.has('doping') && !fields.has('journal') && <section>
      <h2>Допинг-статус препаратов</h2>
      {dopingRecords.length ? <ul>{dopingRecords.map(record => <li key={record.id}>
        {record.catalogMedication?.name || record.medication} · {dopingLabels[record.catalogMedication?.dopingStatus ?? 'CHECK']}
      </li>)}</ul> : <p>Сведений о препаратах нет.</p>}
    </section>}
    {fields.has('journal') && (records.length ? <table>
      <caption>Журнал ветеринарных записей</caption>
      <JournalHeader fields={fields} showSpecialists={showSpecialists} />
      <tbody>{records.map(record => <tr key={record.id}>
        <td>{dateOnly(record.performedAt)}</td>
        <td><strong>{record.title}</strong><div>{recordTypes[record.type]}</div><ProcedureDetails record={record} fields={procedureFields} /></td>
        {showSpecialists && <td>{fields.has(roleFields[specialistRole(record)]) && <SpecialistDetails record={record} fields={fields} />}</td>}
        {fields.has('batch') && <td>{record.batchNumber && `Серия: ${record.batchNumber}`}</td>}
        {fields.has('expiry') && <td>{record.batchExpiresAt && `Годен до ${dateOnly(record.batchExpiresAt)}`}</td>}
        {fields.has('passportEntry') && <td>{record.passportEntry ? 'Внесено в ветпаспорт' : 'Нет отметки в ветпаспорте'}</td>}
        {fields.has('due') && <td>{dateOnly(nextDue(record))}
          {nextDue(record) && record.dueStatus && <div>{dueLabels[record.dueStatus].text}</div>}</td>}
        {fields.has('notes') && <td className="vet-print-text">{record.notes}</td>}
      </tr>)}</tbody>
    </table> : <p>Ветзаписей пока нет.</p>)}
    {fields.has('legacy') && !!(events.length || horse.healthLogs.length) && <>
      <h2>Ранее внесённые процедуры и назначения</h2>
      {events.map(event => <p key={event.id}>{dateOnly(event.eventDate)} · {legacyTypes[event.type] ?? 'Процедура'} · {legacyStatuses[event.status] ?? 'Назначение'}{fields.has('notes') && event.notes && ` · ${event.notes}`}</p>)}
      {horse.healthLogs.map(log => <p key={log.id}>{dateOnly(log.occurredAt)} · {legacyTypes[log.type] ?? 'Процедура'}{fields.has('notes') && log.notes && ` · ${log.notes}`}</p>)}
    </>}
  </>
}

function StallSheet({ stall, data, fields, owner }: { stall?: MapStall; data?: Passport; fields: PrintFields; owner?: PrintOwner | null }) {
  const horse = data?.horse ?? stall?.horse
  const records = data?.horse.vetRecords ?? []
  const feeding = feedingRows(horse?.feedingNotes ?? null)
  const latest = records[0]
  return <>
    {stall ? <p>{zones[stall.zone]} · Денник № {stall.number ?? stall.name}</p>
      : data?.horse.stallNumber && <p>Денник № {data.horse.stallNumber}</p>}
    <HorseHeading title={horse?.name ?? 'Свободный денник'} horseId={horse?.id} fields={fields} />
    {fields.has('identity') && horse && <p>{[data?.horse.breed, horse.sex && sexes[horse.sex], horse.birthYear && `${horse.birthYear} г. р.`].filter(Boolean).join(' · ')}</p>}
    {fields.has('passport') && data && <HorseIdentifiers horse={data.horse} />}
    {fields.has('ownership') && horse?.ownerType && <p>{horse.ownerType === 'private' ? 'Частный постой' : 'Клубная лошадь'}</p>}
    {fields.has('contacts') && horse && <OwnerContact data={data} owner={owner} />}
    <HorseStatus data={data} fields={fields} />
    {horse && <RecentSpecialists records={records} fields={fields} />}
    {latest && (['medication', 'doping', 'batch', 'expiry', 'passportEntry'] as const).some(field => fields.has(field)) && <section>
      <h2>Последняя ветзапись</h2>
      <p>{dateOnly(latest.performedAt)} · {latest.title}</p>
      <ProcedureDetails record={latest} fields={fields} />
    </section>}
    {fields.has('feeding') && <>
      <table><caption>Рацион кормления</caption><thead><tr><th scope="col">Время / корм</th><th scope="col">Рацион</th></tr></thead>
        <tbody>{feeding.rows.map(row => <tr key={row.label}><th scope="row">{row.label}</th><td className="vet-print-text">{row.value.trim() || 'Не указан'}</td></tr>)}</tbody></table>
      {feeding.rest && <p className="vet-print-text">{feeding.rest}</p>}
      <p className="vet-print-text">Поение: {data?.horse.wateringNotes || 'Без отдельных указаний'}</p>
    </>}
    {fields.has('notes') && horse && <>
      <h2>Уход и ограничения</h2><p className="vet-print-text">{data?.horse.careNotes || stall?.notes || 'Нет заметок'}</p>
      {stall?.warnings.map(warning => <p key={warning.neighborId}>{warning.message} · денник {warning.neighborNumber}</p>)}
    </>}
  </>
}

function BlankSheet({ kind, fields, stall }: { kind: VetPrintKind; fields: PrintFields; stall?: MapStall }) {
  const line = (label: string) => <p key={label} className="vet-print-blank-line">{label}<span /></p>
  const showSpecialists = Object.values(roleFields).some(field => fields.has(field))
  const showJournal = kind === 'passport' && fields.has('journal')
  const columns = 2 + Number(showSpecialists) + journalFields.filter(field => fields.has(field)).length
  return <>
    <h1>{vetPrintTitles[kind]}</h1>
    {line('Кличка')}
    {kind === 'stall' && (stall ? <p>Денник № {stall.number ?? stall.name}</p> : line('Денник №'))}
    {fields.has('identity') && line('Порода, пол, год рождения')}
    {fields.has('passport') && <>{line('Чип')}{line('Номер паспорта')}</>}
    {fields.has('ownership') && <p>Тип владения　□ Клубная　□ Частная</p>}
    {fields.has('health') && <p>Допуск к работе　□ Открыт　□ Закрыт</p>}
    {fields.has('pause') && line('Пауза в работе до')}
    {fields.has('chronic') && line('Хронические особенности')}
    {fields.has('feeding') && <>
      <h2>Кормление и поение</h2>
      {feedingRows(null).rows.map(row => line(row.label))}
      {line('Поение')}
    </>}
    {fields.has('contacts') && <>{line('Владелец и телефон')}{line('Экстренный контакт')}</>}
    {Object.entries(specialistRoles).map(([role, label]) => fields.has(roleFields[role as SpecialistRole]) && line(`${label} и телефон`))}
    {fields.has('prevention') && <><h2>Профилактика и исследования</h2>{line('Процедура и плановая дата')}</>}
    {!showJournal && (['medication', 'doping', 'batch', 'expiry'] as const).map(field => fields.has(field) && line(fieldLabels[field]))}
    {!showJournal && fields.has('passportEntry') && <p>Отметка ветпаспорта　□ Внесено</p>}
    {fields.has('notes') && line(kind === 'stall' ? 'Уход и ограничения' : 'Примечания')}
    {showJournal && <table>
      <caption>Журнал ветеринарных записей</caption>
      <JournalHeader fields={fields} showSpecialists={showSpecialists} />
      <tbody>{Array.from({ length: 3 }, (_, row) => <tr key={row}>
        {Array.from({ length: columns }, (_, column) => <td key={column}>&nbsp;</td>)}
      </tr>)}</tbody>
    </table>}
  </>
}

export function VetPrint({ kind, horseId, horseIds, stall, stalls, allowExport = false, blank = false,
  selectionPending = false, stallsLoading = false, fields: selectedFields, onFieldsChange, stallLayout, onStallLayoutChange }: {
  kind: VetPrintKind; horseId?: string | null; horseIds?: string[]; stall?: MapStall; stalls?: MapStall[];
  allowExport?: boolean; blank?: boolean; selectionPending?: boolean; stallsLoading?: boolean; fields?: PrintFields;
  onFieldsChange?: (fields: PrintFields) => void;
  stallLayout?: StallPrintLayout; onStallLayoutChange?: (layout: StallPrintLayout) => void;
}) {
  const { permissions, role } = useRoleAccess()
  const modules = usePermissions()
  const ids = horseIds ?? (isHorseUuid(horseId) ? [horseId] : [])
  const batch = horseIds !== undefined
  const blankSheet = batch && (blank || !ids.length)
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait')
  const [localLayout, setLocalLayout] = useState<StallPrintLayout>('detailed')
  const layout = stallLayout ?? localLayout
  const clubTemplate = kind === 'stall' && layout === 'club'
  const logo = useStallSignLogo(clubTemplate && permissions.healthRead)
  const logoPicker = useRef<HTMLInputElement>(null)
  const [localFields, setLocalFields] = useState(() => defaultPrintFields(kind))
  const fields = selectedFields ?? localFields
  const query = usePrintPassports(ids, permissions.healthRead && !blankSheet)
  const passports = permissions.healthRead && ids.length && !blankSheet ? query.data?.data ?? [] : []
  const stallsByHorse = new Map(stalls?.map(item => [item.horseId, item]))
  const canReadClients = modules.canRead('SCHEDULE') && (isAdministrativeRole(role) || role === 'MANAGER' || role === 'TRAINER')
  const owners = usePrintOwnerContacts(passports.flatMap(({ horse }) =>
    isHorseUuid(horse.ownerId) && !horse.owner?.phone && !stallsByHorse.get(horse.id)?.horse?.owner?.phone ? [horse.ownerId] : []
  ), !clubTemplate && batch && fields.has('contacts') && canReadClients && !stallsLoading)
  const data = passports[0]
  const stallFallback = !batch && kind === 'stall' && stall && !data
  const ready = blankSheet || !!(passports.length || stallFallback)
  const sheets = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!batch) return
    const fit = () => {
      for (const sheet of sheets.current?.querySelectorAll<HTMLElement>('.vet-print-root') ?? []) {
        const content = sheet.firstElementChild
        if (!content) continue
        // Measure with the printable width and font before scaling the whole sheet.
        sheet.classList.add('vet-print-measuring')
        const available = sheet.getBoundingClientRect().height
        const height = content.getBoundingClientRect().height
        sheet.classList.remove('vet-print-measuring')
        sheet.style.setProperty('--vet-print-scale', String(available > 0 && height > available ? available / height : 1))
      }
    }
    window.addEventListener('beforeprint', fit)
    return () => window.removeEventListener('beforeprint', fit)
  }, [batch])
  const exportJson = () => {
    if (!data) return
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `vet-passport-${data.horse.id}.json`
    link.click()
    URL.revokeObjectURL(url)
  }
  return <>
    <div className="vet-print-controls">
      {kind === 'stall' && <fieldset><legend>Макет таблички</legend>
        <Radio.Group name="stall-print-layout" value={layout}
          onChange={event => (onStallLayoutChange ?? setLocalLayout)(event.target.value)} options={[
            { value: 'detailed', label: 'Подробная табличка' }, { value: 'club', label: 'По образцу клуба' },
          ]} />
      </fieldset>}
      {clubTemplate ? <>
        {logo.query.isError && <Alert type="warning" message="Не удалось загрузить логотип клуба"
          action={<Button onClick={() => void logo.query.refetch()}>Повторить</Button>} />}
        {isAdministrativeRole(role) && permissions.healthWrite && <fieldset><legend>Логотип клуба</legend>
          <Space wrap>
            <input ref={logoPicker} type="file" hidden accept="image/jpeg,image/png,image/webp" aria-label="Файл логотипа клуба"
              disabled={logo.busy} onChange={event => {
                const file = event.currentTarget.files?.[0]
                event.currentTarget.value = ''
                if (file) void logo.save(file)
              }} />
            <Button disabled={logo.query.isLoading} loading={logo.busy} onClick={() => logoPicker.current?.click()}>
              {logo.url ? 'Заменить логотип' : 'Загрузить логотип'}
            </Button>
            {logo.url && <Button disabled={logo.busy} onClick={() => void logo.save(null)}>Убрать логотип</Button>}
          </Space>
          {logo.error && <Alert type="error" showIcon message={logo.error} />}
        </fieldset>}
      </> : <>
        <fieldset><legend>Ориентация А4</legend>
        <Radio.Group name="vet-print-orientation" value={orientation} onChange={event => setOrientation(event.target.value)} options={[
          { value: 'portrait', label: 'Книжная' }, { value: 'landscape', label: 'Альбомная' },
        ]} />
      </fieldset>
      <fieldset><legend>Поля бланка</legend><div className="vet-print-options">
        {fieldsByKind[kind].map(field => <Checkbox key={field} checked={fields.has(field)} onChange={event => {
          const next = new Set(fields)
          if (event.target.checked) next.add(field)
          else next.delete(field)
          if (onFieldsChange) onFieldsChange(next)
          else setLocalFields(next)
        }}>{fieldLabels[field]}</Checkbox>)}
      </div></fieldset>
      </>}
      {!blankSheet && query.isLoading && <p role="status">Загрузка веткарт…</p>}
      {!blankSheet && query.isError && <Alert type="error" message="Не удалось загрузить веткарты" action={<Button onClick={() => void query.refetch()}>Повторить</Button>} />}
      {!clubTemplate && fields.has('contacts') && owners.isError && <Alert type="warning" message="Не удалось загрузить контакты владельцев"
        action={<Button onClick={() => void owners.refetch()}>Повторить</Button>} />}
      <Space wrap>
        {allowExport && <Button disabled={!data || query.isFetching} onClick={exportJson}>Экспорт JSON</Button>}
        <Button type="primary" disabled={!ready || (!blankSheet && (query.isLoading || owners.isLoading || stallsLoading))
          || selectionPending || (clubTemplate && (logo.busy || logo.query.isLoading))}
          onClick={() => {
            const images = sheets.current?.querySelectorAll<HTMLImageElement>('.club-stall-sign-logo img')
            if (!images?.length) { window.print(); return }
            void Promise.allSettled(Array.from(images, image => image.decode())).then(() => window.print())
          }}>{allowExport ? 'Печать веткарты' : 'Печать'}</Button>
      </Space>
    </div>
    <div ref={sheets} className={batch ? 'vet-print-batch' : undefined}>
      {(blankSheet || stallFallback ? [undefined] : passports).map(passport => {
        const matchedStall = passport ? stallsByHorse.get(passport.horse.id) : undefined
        const horseStall = matchedStall ?? (stall?.horseId === passport?.horse.id || stallFallback ? stall : undefined)
        const ownerId = passport?.horse.ownerId
        const stallOwner = horseStall?.horse?.owner
        const knownOwner = stallOwner?.phone ? stallOwner : passport?.horse.owner ?? stallOwner
        const owner = (ownerId && canReadClients ? owners.data?.data[ownerId] : undefined) ?? knownOwner
        return <article key={passport?.horse.id ?? 'blank'} aria-label={vetPrintTitles[kind]}
          className={`vet-print-root vet-print-${clubTemplate ? 'landscape' : orientation} vet-print-${kind}`}>
          <div className="vet-print-content">
            {clubTemplate ? <ClubStallSign horse={blankSheet ? undefined : passport?.horse ?? horseStall?.horse} logo={logo.url} />
              : blankSheet ? <BlankSheet kind={kind} fields={fields} stall={blank ? undefined : stall} />
              : kind === 'passport' && passport ? <PassportSheet data={passport} fields={fields} owner={owner} />
                : <StallSheet stall={horseStall} data={passport} fields={fields} owner={owner} />}
          </div>
        </article>
      })}
    </div>
  </>
}
