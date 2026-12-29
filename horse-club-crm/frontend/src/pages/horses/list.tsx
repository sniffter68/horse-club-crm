import { ClubIcon } from '../../components/ClubIcon'
import { getMediaUrl } from '../../apiUrl'
import { ProfileHeader } from '../cards/ProfileDetails'
import { useSearchParams } from 'react-router-dom'
import { isUuid } from '../../uuid'
import { useState } from 'react'
import { PrinterOutlined } from '@ant-design/icons'
import { HorseForm } from './form'
import { CatalogEditAction } from '../catalogs/EditDrawer'
import { Alert, Avatar, Button, Card, DatePicker, Popover, Select, Space, Tag, Typography } from 'antd'
import { TableCellText } from '../../components/ConfigurableTable'
import { CatalogList } from '../catalogs/shared'
import type { Horse, HorseDetails } from '../catalogs/types'
import { dateOnly } from '../cards/format'
import { CardLink, DetailsModal } from '../cards/shared'
import { useCatalogPermissions } from '../catalogs/permissions'
import { HorseStatusEditor } from '../stable/horse-status'
import { useRoleAccess } from '../../access'
import { sexes } from '../stalls/mapTypes'
import { StallSign } from '../stalls/sign'
import dayjs from 'dayjs'
import ruDatePicker from 'antd/es/date-picker/locale/ru_RU'
import { HorseLoad, HorseProfileBody } from './HorseProfileBody'
import { todayInClub, useHorseCatalogWorkload } from './useHorseCatalogWorkload'
import { horseCategory, workloadDisplay, type HorseCategory } from './horseCatalogView'
import './horse-v2.css'

function HorseStatusTag({ horse }: { horse: Horse }) {
  const category = horseCategory(horse)
  const quarantine = horse.status === 'quarantine' || horse.healthStatus === 'QUARANTINE'
  const label = horse.deletedAt ? 'В архиве' : quarantine ? 'Карантин' : horse.healthStatus === 'RETIRED' ? 'Выбыла' : category === 'health' ? 'Болеет' :
    category === 'rest' ? horse.status === 'rest' ? 'Отдых' : 'Недоступна' : category === 'available' ? 'Доступна' : 'Статус не указан'
  return <Tag className={`crm-tag${category === 'other' ? '' : ` crm-tag--${category === 'health' ? 'danger' : category === 'rest' ? 'warning' : 'success'}`}`}>
    {label}{quarantine && horse.quarantineUntil && ` до ${dateOnly(horse.quarantineUntil)}`}
  </Tag>
}

export function HorseList() {
  const { canManage } = useCatalogPermissions()
  const { permissions } = useRoleAccess()
  const [searchParams] = useSearchParams()
  const linkedId = searchParams.get('horseId')
  const [selectedId, setSelectedId] = useState<string | undefined>(linkedId && isUuid(linkedId) ? linkedId : undefined)
  const [printHorseId, setPrintHorseId] = useState<string>()
  const [date, setDate] = useState(todayInClub)
  const [category, setCategory] = useState<HorseCategory>('all')
  const [animalType, setAnimalType] = useState<'HORSE' | 'PONY'>()
  const load = useHorseCatalogWorkload(date)
  const byId = new Map(load.rows.map(row => [row.horseId, row]))
  const matchesType = (horse: Horse) => !animalType || (horse.animalType ?? 'HORSE') === animalType
  const filter = (horse: Horse) => matchesType(horse) && (category === 'all' || horseCategory(horse) === category)
  const closeCard = () => { setSelectedId(undefined); load.refresh() }
  const filters = (rows: readonly Horse[], total?: number) => {
    const visible = rows.filter(matchesType)
    const groups: {key: HorseCategory; label: string}[] = [
      {key: 'all', label: 'Все'}, {key: 'available', label: 'Доступны'}, {key: 'rest', label: 'Отдых'}, {key: 'health', label: 'Лечение / карантин'},
      ...(visible.some(horse => horseCategory(horse) === 'other') ? [{key: 'other' as const, label: 'Прочие'}] : []),
    ]
    return <><div className="horse-catalog-filters" role="group" aria-label="Статус лошади">
      {groups.map(group => <Button key={group.key} aria-pressed={category === group.key} onClick={() => setCategory(group.key)}>
        {group.key !== 'all' && <span className={`horse-filter-dot horse-filter-dot--${group.key}`} />}{group.label}
        <span className="horse-filter-count">{group.key === 'all' ? visible.length : visible.filter(horse => horseCategory(horse) === group.key).length}</span>
      </Button>)}
      <Typography.Text type="secondary" className="horse-catalog-filter-hint">{total !== undefined && total > rows.length ? 'Фильтры и числа на текущей странице' : 'Нагрузка за выбранный день'}</Typography.Text>
    </div>{load.error && <Alert showIcon type="warning" message="Не удалось загрузить нагрузку" description={load.error} action={<Button size="small" onClick={load.refresh}>Повторить</Button>} />}</>
  }
  return <div className="horse-catalog-v2">
    <CatalogList<Horse> resource="horses" onSearchSelect={setSelectedId} storageKey="horse_crm_horses_columns_v1" defaultHiddenColumns={['riderLevel', 'minRestMinutes', 'description']} title="Лошади"
      presentation={{ pageSize: 20, subtitle: 'Доступность, рабочая нагрузка и управление конюшней', titleCreate: true, filter, summary: filters, onDataUpdated: load.refresh }}
      toolbar={<><Select aria-label="Тип животного" placeholder="Все типы" allowClear value={animalType} onChange={setAnimalType} options={[{value:'HORSE',label:'Лошади'},{value:'PONY',label:'Пони'}]} />
        {load.enabled && <DatePicker aria-label="Дата нагрузки" locale={ruDatePicker} format="DD.MM.YYYY" value={dayjs(date)} allowClear={false} onChange={value => { if (value) setDate(value.format('YYYY-MM-DD')) }} />}
      </>}
      renderCard={(horse, actions) => {
        const workload = byId.get(horse.id)
        const view = workloadDisplay(horse, workload)
        return <Card className="horse-catalog-card" size="small">
          <div className="horse-catalog-card__identity">
            <Avatar shape="square" className="horse-catalog-card__photo" size={53} src={horse.imageUrl ? getMediaUrl(horse.imageUrl) : undefined} icon={!horse.imageUrl ? <ClubIcon name="horse" width={28} height={28} /> : undefined} />
            <div className="horse-catalog-card__meta">
              <CardLink onClick={() => setSelectedId(horse.id)}>{horse.name}</CardLink>
              <Typography.Text type="secondary" title={[horse.breed, horse.coat, horse.sex ? sexes[horse.sex] : null].filter(Boolean).join(' · ')}>{[horse.animalType === 'PONY' ? 'Пони' : null, horse.breed, horse.coat].filter(Boolean).join(' · ') || 'Характеристики не указаны'}</Typography.Text>
              <HorseStatusTag horse={horse} />
            </div>
            {actions && <div className="horse-catalog-card__actions">{actions}</div>}
          </div>
          <HorseLoad horse={horse} workload={workload} loading={load.loading} enabled={load.enabled} />
          <div className="horse-catalog-card__bottom"><span>Мин. отдых <strong>{view.rest ?? '—'} мин</strong></span>
            <span>{view.row?.status === 'OVERLOADED' ? 'Перегрузка' : view.remaining !== undefined ? `До лимита ${view.remaining} мин` : `Лимит ${view.limit ?? '—'} мин`}</span></div>
        </Card>
      }} columns={[
      { key: 'name', fixed: 'left', width: 180, title: 'Кличка / Фото', sorter: true, render: (_: unknown, row) => <Space size={8}><Avatar shape="square" size={32} src={row.imageUrl ? <img src={getMediaUrl(row.imageUrl)} alt={row.name} /> : undefined}>{row.name.slice(0, 1)}</Avatar><CardLink onClick={() => setSelectedId(row.id)}>{row.name}</CardLink></Space> },
      { key: 'breed', align: 'center', width: 130, dataIndex: 'breed', title: 'Порода', sorter: true },
      { key: 'coat', align: 'center', width: 110, dataIndex: 'coat', title: 'Масть' },
      { key: 'description', width: 160, dataIndex: 'description', title: 'Особенности', render: (value: string | null) => <TableCellText>{value}</TableCellText> },
      { key: 'riderLevel', align: 'center', width: 140, dataIndex: 'riderLevel', title: 'Уровень всадника', sorter: true },
      { key: 'maxDailyMinutes', align: 'right', width: 115, dataIndex: 'maxDailyMinutes', title: 'Лимит нагрузки, мин/день', sorter: true },
      { key: 'minRestMinutes', align: 'right', width: 115, dataIndex: 'minRestMinutes', title: 'Минимальный отдых, мин', sorter: true },
      { key: 'isUnavailable', align: 'center', width: 130, dataIndex: 'isUnavailable', title: 'Статус', sorter: true,
        render: (_, horse) => horse.deletedAt ? <Tag>В архиве</Tag> : <HorseStatusTag horse={horse} /> },
    ]} />
    <DetailsModal<HorseDetails> resource="horses" id={selectedId} title="Карточка лошади" onClose={closeCard} width={1076} profileClassName="horse-profile-v2" centered footer={<Button onClick={closeCard}>Закрыть</Button>}
      header={horse => <ProfileHeader title="Карточка лошади" name={horse.name}
        avatar={<Avatar shape="square" size={64} className="horse-profile-photo" src={horse.imageUrl ? getMediaUrl(horse.imageUrl) : undefined} icon={!horse.imageUrl ? <ClubIcon name="horse" width={40} height={40} /> : undefined} />}
        badges={horse.deletedAt ? <Tag>Лошадь в архиве</Tag> : <><HorseStatusTag horse={horse} />{horse.ownerType && <Tag className="crm-tag crm-tag--accent">{horse.ownerType === 'private' ? 'Частная' : 'Клубная'}</Tag>}</>}
        actions={<>
          {!horse.deletedAt && <>
            <CatalogEditAction resource="horses" id={horse.id}><HorseForm action="edit" /></CatalogEditAction>
            {canManage && <HorseStatusEditor horse={horse} cardAction />}
          </>}
          {permissions.healthRead && isUuid(horse.id) && <Popover trigger="click" placement="bottomRight" getPopupContainer={trigger => trigger.parentElement!}
            content={<Button icon={<PrinterOutlined />} onClick={() => setPrintHorseId(horse.id)}>Печать таблички на денник</Button>}>
            <Button>Ещё ···</Button></Popover>}
        </>} />} >
      {(horse, ready) => <HorseProfileBody key={horse.id} horse={horse} ready={ready} date={date} workload={byId.get(horse.id)}
        loading={load.loading} enabled={load.enabled} revision={load.revision} />}
    </DetailsModal>
    {permissions.healthRead && printHorseId && <StallSign horseId={printHorseId} onClose={() => setPrintHorseId(undefined)} />}
  </div>
}

