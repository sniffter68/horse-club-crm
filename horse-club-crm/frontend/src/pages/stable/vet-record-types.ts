import type { VetEvent } from './types'

export const recordTypes = { VACCINATION: 'Вакцинация', DEWORMING: 'Глистогон', BLOOD_TEST: 'Кровь', FARRIER: 'Ковка / расчистка', EXAMINATION: 'Осмотр', TREATMENT: 'Лечение', DENTAL: 'Стоматология', CASTRATION: 'Кастрация', TEETH_FLOATING: 'Подпиливание зубов' } as const
export type RecordType = keyof typeof recordTypes
export interface VetSettings {
  templateId?: string | null
  intervalDays?: number | null
  reminderDays?: number | null
  autoSchedule?: boolean
  quarantineDays?: number | null
}
export function vetSettings(value?: VetSettings) {
  return {
    intervalDays: value?.intervalDays ?? null, reminderDays: value?.reminderDays ?? null,
    autoSchedule: value?.autoSchedule ?? true, quarantineDays: value?.quarantineDays ?? null,
  }
}
export const healthStatuses = { HEALTHY: 'Здорова', TREATMENT: 'На лечении', QUARANTINE: 'Карантин', RETIRED: 'Выбыла / пенсия' } as const
export type HealthStatus = keyof typeof healthStatuses
export interface VetHorse { id: string; name: string; healthStatus: HealthStatus; quarantineUntil?: string | null; breed?: string; birthYear?: number; ownerType?: string }
export const specialistRoles = { VET: 'Ветеринарный врач', FARRIER: 'Коваль', CLINIC: 'Клиника / лаборатория' } as const
export type SpecialistRole = keyof typeof specialistRoles
export interface VetSpecialist {
  id: string; name: string; role: SpecialistRole; phone?: string | null; contactNote?: string | null
}
export const dopingLabels = { PROHIBITED: 'Запрещённое', CONTROLLED: 'Контролируемое', UNREGULATED: 'Не регулируется', CHECK: 'Уточнить' }
export const vetPrintTitles = { stall: 'Табличка на денник', passport: 'Веткарта лошади' }
export type VetPrintKind = keyof typeof vetPrintTitles
export interface VetRecord extends VetSettings {
  id: string; horseId: string; horse: VetHorse; type: RecordType; title: string; performedAt: string; nextDueDate?: string | null; nextDueAt?: string | null
  specialist: string; medication?: string | null; notes?: string | null; cost?: string | null; documentUrl?: string | null
  specialistId?: string | null; catalogSpecialist?: VetSpecialist | null
  procedureId?: string | null; procedure?: { id: string; name: string; code: string } | null
  medicationId?: string | null; catalogMedication?: { id: string; name: string; dopingStatus?: keyof typeof dopingLabels } | null
  batchNumber?: string | null; batchExpiresAt?: string | null; workPauseUntil?: string | null; passportEntry?: boolean
  createdBy?: { email: string }; dueStatus?: VetDueStatus; reminderAt?: string | null
}
export type VetDueStatus = 'overdue' | 'soon' | 'current' | 'none' | 'completed' | 'superseded' | 'manual'
export const dueLabels = {
  overdue: { text: 'Просрочено', color: 'danger' },
  soon: { text: 'Скоро', color: 'warning' },
  current: { text: 'Запланировано', color: 'success' },
  none: { text: 'Без срока', color: 'accent' },
  completed: { text: 'Следующая выполнена', color: 'success' },
  superseded: { text: 'Архивный срок', color: 'accent' },
  manual: { text: 'Без автоназначения', color: 'accent' },
} satisfies Record<VetDueStatus, { text: string; color: string }>
export type VetBucket = 'overdue' | 'next14Days' | 'next30Days' | 'thisMonth'
export type VetReminder = Pick<VetEvent, 'id' | 'horseId' | 'horse' | 'title' | 'type' | 'eventDate' | 'status'>
export type VetSummary = Record<VetBucket, VetRecord[]> & { reminders?: Record<VetBucket, VetReminder[]>; restrictedHorses: VetHorse[] }
export const recordIntervals: Partial<Record<RecordType, number>> = { VACCINATION: 365, DEWORMING: 90, BLOOD_TEST: 180, FARRIER: 45, DENTAL: 365 }
