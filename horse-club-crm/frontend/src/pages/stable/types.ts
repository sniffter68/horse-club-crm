import type { VetSettings } from './vet-record-types'

// API keys match Prisma VetEventType; Russian labels are presentation only.
export const vetTypes = { vaccination: 'Вакцинация', deworming: 'Дегельминтизация', shoeing: 'Ковка', vet_check: 'Осмотр ветеринара', dentist: 'Стоматолог', CASTRATION: 'Кастрация', TEETH_FLOATING: 'Подпиливание зубов', BLOOD_TEST: 'Анализ крови', TREATMENT: 'Лечение' } as const
export const horseStatuses = { active: 'Доступна', rest: 'Отдых', sick: 'Болеет', quarantine: 'Карантин' }
export type VetType = keyof typeof vetTypes
export function vetTypeForApi(value: unknown): VetType {
  if (typeof value !== 'string' || !Object.hasOwn(vetTypes, value)) {
    throw new Error('Выберите процедуру из списка')
  }
  return value as VetType
}
export interface VetEvent extends VetSettings {
  id: string; horseId: string; type: VetType; eventDate: string; nextDueDate: string | null;
  status: 'scheduled' | 'completed' | 'overdue'; performedBy: string | null; notes: string | null;
  title?: string; source?: 'record' | 'healthLog' | 'calendar'; predecessorId?: string | null;
  reminderAt?: string | null;
  reminderActive?: boolean;
  skipNextDate?: boolean;
  followup?: { id: string; eventDate: string; status: VetEvent['status'] } | null;
  horse: { id: string; name: string; status: string; healthStatus?: import('./vet-record-types').HealthStatus; quarantineUntil?: string | null }
}
export const vetEventLabels = { scheduled: 'Запланировано', completed: 'Выполнено', overdue: 'Просрочено' } as const
export const boardingServices = { feed_supplements: 'Подкормки', exerciser_machine: 'Шагалка', blanket_wash: 'Стирка попоны', training_rider: 'Работа берейтора' }
export interface BoardingExpense {
  id: string; amount: string; createdAt: string; description: string | null; billingMonth: string | null;
  boardingDailyLog: { serviceType: string; performedBy: string | null; performedAt: string; notes: string | null } | null
}
