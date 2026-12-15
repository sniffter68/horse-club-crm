import { Tag } from 'antd'
import { DateTime } from 'luxon'
import { CatalogList } from '../catalogs/shared'
import { CLUB_TIME_ZONE } from '../schedule/time'
import { dueLabels } from '../stable/vet-record-types'
import { dateOnly } from '../cards/format'
import type { HealthLogType, HorseHealthLog } from './types'

const typeLabels: Record<HealthLogType, string> = {
  VACCINATION: 'Вакцинация',
  FARRIER: 'Коваль',
  DEWORMING: 'Дегельминтизация',
  INSPECTION: 'Осмотр',
}

const typeColors: Record<HealthLogType, string> = {
  VACCINATION: 'blue',
  FARRIER: 'gold',
  DEWORMING: 'purple',
  INSPECTION: 'green',
}

function formatDate(value: string | null): string {
  return value ? DateTime.fromISO(value, { zone: CLUB_TIME_ZONE }).toFormat('dd.MM.yyyy HH:mm') : '—'
}

export function HorseHealthLogList() {
  return <CatalogList<HorseHealthLog> resource="horse-health-logs" title="Старый журнал здоровья" columns={[
    { key: 'horse', title: 'Лошадь', render: (_, { horse }) => <>{horse.name}
      {horse.healthStatus === 'QUARANTINE' && <div><Tag className="crm-tag crm-tag--warning">
        Карантин{horse.quarantineUntil && ` до ${dateOnly(horse.quarantineUntil)}`}
      </Tag></div>}
    </> },
    { key: 'type', dataIndex: 'type', title: 'Событие', sorter: true,
      render: (value: HealthLogType) => <Tag color={typeColors[value]}>{typeLabels[value]}</Tag> },
    { key: 'occurredAt', dataIndex: 'occurredAt', title: 'Дата события (Москва)', sorter: true,
      render: (value: string) => formatDate(value) },
    { key: 'nextDueAt', dataIndex: 'nextDueAt', title: 'Следующая дата', sorter: true,
      render: (value: string | null, log) => {
        if (!value) return '—'
        const status = log.dueStatus ? dueLabels[log.dueStatus] : undefined
        return <Tag className={status ? `crm-tag crm-tag--${status.color}` : undefined}>{formatDate(value)}{status && ` · ${status.text}`}</Tag>
      } },
    { key: 'notes', dataIndex: 'notes', title: 'Заметки', ellipsis: true },
  ]} />
}
