import { ClubIcon } from '../../components/ClubIcon'
import { getMediaUrl } from '../../apiUrl'
import { horseServiceSettings } from './serviceAvailability'
import { horseAnimalTypeLabels } from './animalType'
import { ProfileHeader, ProfileSection, ProfileFields } from '../cards/ProfileDetails'
import { Link, useSearchParams } from 'react-router-dom'
import { isUuid } from '../../uuid'
import { useState } from 'react'
import { PrinterOutlined } from '@ant-design/icons'
import { HorseForm } from './form'
import { CatalogEditAction } from '../catalogs/EditDrawer'
import { Alert, Avatar, Button, Card, Empty, List, Space, Tabs, Tag, Typography } from 'antd'
import { TableCellText } from '../../components/ConfigurableTable'
import { money } from '../catalogs/format'
import { CatalogList } from '../catalogs/shared'
import type { Horse, HorseDetails } from '../catalogs/types'
import { dateOnly, dateTime, personName } from '../cards/format'
import { CardLink, DetailsModal } from '../cards/shared'
import { QuickBoardingActions } from '../boarding-contracts/quick'
import { HorseFeeding } from './feeding'
import { HorseBoardingExpenses } from '../stable/boarding'
import { VetJournal } from '../stable/vet'
import { useCatalogPermissions } from '../catalogs/permissions'
import { HorseStatusEditor } from '../stable/horse-status'
import { horseStatuses } from '../stable/types'
import { HorseIssues } from '../schedule/HorseIssues'
import { useRoleAccess } from '../../access'
import { sexes } from '../stalls/mapTypes'
import { StallSign } from '../stalls/sign'

function HorseStatusTag({ horse }: { horse: Horse }) {
  const quarantine = horse.status === 'quarantine' || horse.healthStatus === 'QUARANTINE'
  return <Tag className={`crm-tag crm-tag--${quarantine || horse.status === 'sick' ? 'danger' : horse.isUnavailable ? 'warning' : 'success'}`}>
    {quarantine ? 'Карантин' : horse.status ? horseStatuses[horse.status] : horse.isUnavailable ? 'Недоступна' : 'Доступна'}
    {quarantine && horse.quarantineUntil && ` до ${dateOnly(horse.quarantineUntil)}`}
  </Tag>
}

export function HorseList() {
  const { canManage } = useCatalogPermissions()
  const { permissions } = useRoleAccess()
  const [searchParams] = useSearchParams()
  const linkedId = searchParams.get('horseId')
  const [selectedId, setSelectedId] = useState<string | undefined>(linkedId && isUuid(linkedId) ? linkedId : undefined)
  const [printHorseId, setPrintHorseId] = useState<string>()
  return <>
    <CatalogList<Horse> resource="horses" onSearchSelect={setSelectedId} storageKey="horse_crm_horses_columns_v1" defaultHiddenColumns={['riderLevel', 'minRestMinutes', 'description']} title="Лошади" renderCard={(horse, actions) => <Card className="horse-catalog-card" size="small">
      <div className="horse-catalog-card__identity">
        <Avatar shape="square" className="horse-catalog-card__photo" size={104} src={horse.imageUrl ? getMediaUrl(horse.imageUrl) : undefined} icon={!horse.imageUrl ? <ClubIcon name="horse" width={42} height={42} /> : undefined} />
        <div className="horse-catalog-card__meta">
          <CardLink onClick={() => setSelectedId(horse.id)}>{horse.name}</CardLink>
          <Typography.Text type="secondary">{[horse.breed, horse.coat, horse.sex ? sexes[horse.sex] : null].filter(Boolean).join(' · ') || 'Характеристики не указаны'}</Typography.Text>
          {horse.deletedAt ? <Tag>В архиве</Tag> : <HorseStatusTag horse={horse} />}
        </div>
      </div>
      <dl className="horse-catalog-card__facts">
        <div><dt>Лимит нагрузки</dt><dd>{horse.maxDailyMinutes ?? '—'} мин/день</dd></div>
        <div><dt>Минимальный отдых</dt><dd>{horse.minRestMinutes ?? '—'} мин</dd></div>
      </dl>
      {actions && <div className="horse-catalog-card__actions">{actions}</div>}
    </Card>} columns={[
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
    <DetailsModal<HorseDetails> resource="horses" id={selectedId} title="Карточка лошади" onClose={() => setSelectedId(undefined)} width={960}
      header={horse => <ProfileHeader title="Карточка лошади" name={horse.name}
        avatar={<Avatar shape="square" size={88} className="horse-profile-photo" src={horse.imageUrl ? getMediaUrl(horse.imageUrl) : undefined} icon={!horse.imageUrl ? <ClubIcon name="horse" width={40} height={40} /> : undefined} />}
        badges={horse.deletedAt ? <Tag>Лошадь в архиве</Tag> : <HorseStatusTag horse={horse} />}
        actions={<>
          {!horse.deletedAt && <>
            <CatalogEditAction resource="horses" id={horse.id}><HorseForm action="edit" /></CatalogEditAction>
            {canManage && <HorseStatusEditor horse={horse} cardAction />}
          </>}
          {permissions.healthRead && isUuid(horse.id) && <Button icon={<PrinterOutlined />} onClick={() => setPrintHorseId(horse.id)}>
            Печать таблички на денник
          </Button>}
        </>} />} >
      {(horse, ready) => <Space direction="vertical" size="large" style={{ width: '100%' }}>
        <ProfileSection title="Доступность для занятий" icon="riding"><Space wrap>
          {horseServiceSettings.filter(setting => horse[setting.key] !== false).map(setting => <Tag className="crm-tag crm-tag--success" key={setting.key}>{setting.title}</Tag>)}
          {horseServiceSettings.every(setting => horse[setting.key] === false) && <span>Все направления отключены</span>}
        </Space></ProfileSection>
        {horse.deletedAt && <Alert type="info" showIcon message="Лошадь в архиве" description="История занятий, постоя и ветеринарные записи сохранены. Назначение на занятия недоступно." />}
        <ProfileSection title="Основная информация" icon="horse"><ProfileFields items={[
          { label: 'Тип животного', value: <Tag className="crm-tag">{horseAnimalTypeLabels[horse.animalType ?? 'HORSE']}</Tag> },
          { label: 'Пол', value: horse.sex ? sexes[horse.sex] : 'Не указан' },
          { label: 'Порода', value: horse.breed || 'Не указана' },
          { label: 'Масть', value: horse.coat || 'Не указана' },
          { label: 'Год рождения', value: horse.birthYear || 'Не указан' },
          { label: 'Тип принадлежности', value: horse.ownerType === 'private' ? 'Частная' : 'Клубная' },
          { label: 'Владелец', value: horse.ownerType === 'club' ? 'Клуб' : horse.owner
            ? isUuid(horse.owner.id) ? <Link to={`/clients?clientId=${horse.owner.id}`}>{personName(horse.owner)}</Link> : personName(horse.owner)
            : 'Не указан' },
          { label: 'Текущий денник и корпус', value: permissions.boardingAccess && horse.stall
            ? <Link to={`/stable?stallId=${horse.stall.id}`}>{horse.stall.building?.name || 'Корпус не указан'} · Денник {horse.stall.number || horse.stall.name}</Link>
            : 'Не назначен' },
          { label: 'Статус постоя', value: horse.currentBoardingContract
            ? horse.currentBoardingContract.status === 'ACTIVE' ? 'Активен' : 'Приостановлен' : 'Нет действующего договора' },
        ]} /></ProfileSection>
        <ProfileSection title="Рабочие нормативы" icon="clock"><ProfileFields items={[
          { label: 'Лимит дневной нагрузки', value: `${horse.maxDailyMinutes ?? '—'} мин/день` },
          { label: 'Минимальный отдых', value: `${horse.minRestMinutes ?? '—'} мин` },
          { label: 'Рекомендуемый уровень всадника', value: horse.riderLevel || 'Не указан' },
        ]} /></ProfileSection>
        {permissions.boardingAccess && <section><Typography.Title level={5}>Постой</Typography.Title>
          {!horse.deletedAt && <QuickBoardingActions key={horse.id} context={{ kind: 'HORSE', id: horse.id, name: horse.name, ownerClientId: horse.owner?.id ?? horse.currentBoardingContract?.client?.id }}
            contracts={horse.boardingContracts} currentContract={horse.currentBoardingContract} disabled={!ready} />}
          {horse.boardingContracts.length ? <List dataSource={horse.boardingContracts} renderItem={contract => <List.Item>
            <Space wrap><Tag color={contract.status === 'ACTIVE' ? 'green' : 'default'}>{contract.status}</Tag>
              <span>{contract.client ? personName(contract.client) : 'Лошадь клуба'}</span><span>Денник: {contract.stall?.name || contract.stall?.number || 'не назначен'}</span>
              {contract.client && <span>{money(contract.monthlyRate)} / мес.</span>}</Space>
          </List.Item>} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Постоя нет" />}
        </section>}
        <HorseFeeding key={horse.id} horse={horse} disabled={!ready || !!horse.deletedAt} />
        <Tabs destroyOnHidden items={[
          ...(canManage && permissions.boardingAccess ? [{ key: 'boarding', label: 'Постой и расходы', children: <HorseBoardingExpenses horseId={horse.id} privateBoarding={Boolean(horse.currentBoardingContract?.client)} /> }] : []),
          ...(permissions.healthRead ? [{ key: 'vet', label: 'Здоровье и ковка', children: <VetJournal key={horse.id} horseId={horse.id} /> }] : []),
        ]} />
        {!horse.deletedAt && <ProfileSection title="Предстоящие занятия и расписание" icon="calendar">
          <HorseIssues key={horse.id} horseId={horse.id} />
        </ProfileSection>}
        <section><Typography.Title level={5}>Последние занятия</Typography.Title>
          {horse.bookings.length ? <List dataSource={horse.bookings} renderItem={booking => <List.Item>
            <Space wrap><span>{dateTime(booking.lesson.startTime)}</span><strong>{booking.lesson.service.title || booking.lesson.service.name}</strong>
              <span>{personName(booking.client)}</span><Tag>{booking.attendanceStatus}</Tag></Space>
          </List.Item>} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Занятий нет" />}
        </section>
      </Space>}
    </DetailsModal>
    {permissions.healthRead && printHorseId && <StallSign horseId={printHorseId} onClose={() => setPrintHorseId(undefined)} />}
  </>
}

