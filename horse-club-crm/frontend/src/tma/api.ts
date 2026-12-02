import { withDeadline } from '../../../tma/src/deadline'
import { getApiBaseUrl } from '../apiUrl'
import { apiErrorMessage } from '../httpClient'
import { notifyApiFailure } from '../apiFeedback'
import type { HorseAnimalType } from '../pages/catalogs/types'

export type LessonStatus = 'SCHEDULED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW'
export interface TrainerLesson {
  id: string
  startTime: string
  endTime: string
  status: LessonStatus
  trainerName?: string
  serviceName: string
  requiredHorseAnimalType?: HorseAnimalType
  clientName: string
  horseId: string | null
  horseName: string | null
  notes: string | null
  participants: { bookingId: string; clientName: string; horseId: string | null; horseName: string | null }[]
}
export interface TrainerSession {
  role?: 'ADMIN' | 'TRAINER' | 'STAFF'
  authenticated: true
  access_token: string
  trainer: { trainerId: string; name: string }
  accessLevel: 'FULL' | 'READ_ONLY'
}
export type TrainerAuthResponse = TrainerSession | { authenticated: false; reason: 'NOT_LINKED' }
export interface TmaHorse { id: string; name: string; animalType?: HorseAnimalType }

export class TmaApiError extends Error {
  readonly status: number
  constructor(message: string, status: number) { super(message); this.status = status }
}

export async function tmaRequest<T>(path: string, token: string | null, options: RequestInit = {}): Promise<T> {
  try { return await withDeadline(async signal => {
    const response = await fetch(`${getApiBaseUrl()}/tma/${path}`, { ...options, credentials: 'omit', cache: 'no-store',
      signal,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } })
    if (!response.ok) {
      let body: unknown
      try { body = await response.json() } catch { /* Proxy failures can return HTML. */ }
      const message = body && typeof body === 'object' && 'message' in body ? body.message : undefined
      throw new TmaApiError(apiErrorMessage(message, response.status), response.status)
    }
    return response.json() as Promise<T>
  }, options.signal ?? undefined) }
  catch (cause: unknown) {
    if (options.signal?.aborted) throw cause
    const failure = cause instanceof TmaApiError ? cause : new TmaApiError(apiErrorMessage(undefined, 0), 0)
    notifyApiFailure({ message: failure.message, statusCode: failure.status })
    throw failure
  }
}

export type TmaBootstrapResponse =
  | { role: 'UNLINKED_CLIENT'; needsPhoneLink: true }
  | { role: 'CLIENT'; token: string | null; user: { telegramId: string; firstName: string }; clientId: string | null; clientName: string | null }
  | { role: 'TRAINER' | 'ADMIN' | 'STAFF'; token: string; trainerId: string | null; user: { id: string; name: string }; accessLevel: 'FULL' | 'READ_ONLY' }
