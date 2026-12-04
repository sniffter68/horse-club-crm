import type { VetEvent } from './types'

export const recordTypes = { VACCINATION: 'Вакцинация', DEWORMING: 'Глистогон', BLOOD_TEST: 'Кровь', FARRIER: 'Ковка / расчистка', EXAMINATION: 'Осмотр', TREATMENT: 'Лечение', DENTAL: 'Стоматология', CASTRATION: 'Кастрация', TEETH_FLOATING: 'Подпиливание зубов' } as const
export type RecordType = keyof typeof recordTypes
export const healthStatuses = { HEALTHY: 'Здорова', TREATMENT: 'На лечении', QUARANTINE: 'Карантин', RETIRED: 'Выбыла / пенсия' } as const
export type HealthStatus = keyof typeof healthStatuses
export interface VetHorse { id: string; name: string; healthStatus: HealthStatus; quarantineUntil?: string | null; breed?: string; birthYear?: number; ownerType?: string }
export interface VetRecord {
  id: string; horseId: string; horse: VetHorse; type: RecordType; title: string; performedAt: string; nextDueDate?: string | null
  specialist: string; medication?: string | null; notes?: string | null; cost?: string | null; documentUrl?: string | null
  createdBy?: { email: string }; dueStatus?: VetDueStatus
}
export type VetDueStatus = 'overdue' | 'soon' | 'current' | 'none' | 'completed' | 'superseded'
export const dueLabels = {
  overdue: { text: 'Просрочено', color: 'danger' },
  soon: { text: 'Скоро', color: 'warning' },
  current: { text: 'Запланировано', color: 'success' },
  none: { text: 'Без срока', color: 'accent' },
  completed: { text: 'Следующая выполнена', color: 'success' },
  superseded: { text: 'Архивный срок', color: 'accent' },
} satisfies Record<VetDueStatus, { text: string; color: string }>
export type VetBucket = 'overdue' | 'next14Days' | 'next30Days' | 'thisMonth'
export type VetReminder = Pick<VetEvent, 'id' | 'horseId' | 'horse' | 'title' | 'type' | 'eventDate' | 'status'>
export type VetSummary = Record<VetBucket, VetRecord[]> & { reminders?: Record<VetBucket, VetReminder[]>; restrictedHorses: VetHorse[] }
export const recordIntervals: Partial<Record<RecordType, number>> = { VACCINATION: 365, DEWORMING: 90, BLOOD_TEST: 180, FARRIER: 45, DENTAL: 365 }
export const recordTemplates: Partial<Record<RecordType, string[]>> = {
  VACCINATION: ['Грипп + столбняк', 'Сибирская язва', 'Бешенство', 'Ринопневмония', 'Дерматомикозы'],
  DEWORMING: ['Ивермектин (дегельминтизация)'], BLOOD_TEST: ['Исследование крови на САП / ИНАН', 'Случная болезнь', 'Бруцеллёз'],
  FARRIER: ['Плановая расчистка', 'Ковка передних копыт'], EXAMINATION: ['Плановый осмотр'], DENTAL: ['Пилка зубов'],
  CASTRATION: ['Кастрация'], TEETH_FLOATING: ['Подпиливание зубов'],
}
