import type { Dayjs } from 'dayjs'
import type { VetDueStatus, VetHorse } from '../stable/vet-record-types'

export type HealthLogType = 'VACCINATION' | 'FARRIER' | 'DEWORMING' | 'INSPECTION'

export interface HorseHealthLogValues {
  horseId: string
  type: HealthLogType
  occurredAt: Dayjs | string
  nextDueAt?: Dayjs | string | null
  notes?: string | null
}

export interface HorseHealthLog extends Omit<HorseHealthLogValues, 'occurredAt' | 'nextDueAt'> {
  id: string
  occurredAt: string
  nextDueAt: string | null
  dueStatus?: VetDueStatus
  horse: Pick<VetHorse, 'id' | 'name' | 'quarantineUntil'> & Partial<Pick<VetHorse, 'healthStatus'>>
  createdAt: string
  updatedAt: string
}
