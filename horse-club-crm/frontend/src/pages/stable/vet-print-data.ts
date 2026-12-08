import { useCustom } from '@refinedev/core'
import { useState } from 'react'
import { getMediaUrl } from '../../apiUrl'
import { dataProvider } from '../../dataProvider'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import type { MapHorse } from '../stalls/mapTypes'
import { isHorseUuid } from './horseId'
import type { VetHorse, VetRecord } from './vet-record-types'

type LegacyEntry = { id: string; type: string; notes?: string }
export type PrintOwner = NonNullable<MapHorse['owner']>
export type Passport = { horse: VetHorse & {
  sex?: MapHorse['sex']; stallNumber?: string | null; feedingNotes?: string | null;
  microchipNumber?: string | null; passportNumber?: string | null; chronicNotes?: string | null;
  ownerId?: string | null; owner?: PrintOwner | null;
  emergencyContact?: string | null; careNotes?: string | null; wateringNotes?: string | null;
  status?: string; isUnavailable?: boolean; unavailableReason?: string | null;
  vetRecords: VetRecord[];
  vetEvents: (LegacyEntry & { eventDate: string; status: string; sourceVetRecordId?: string; sourceHealthLogId?: string })[];
  healthLogs: (LegacyEntry & { occurredAt: string })[];
}; generatedAt: string }

type ClubBranding = { logoUrl: string | null }
const brandingUrl = `${API_URL}/settings/club-branding`

export function useStallSignLogo(enabled: boolean) {
  const { query } = useCustom<ClubBranding>({ url: brandingUrl, method: 'get', errorNotification: false,
    queryOptions: { enabled, retry: false } })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save(file: File | null) {
    if (busy) return
    setError('')
    if (file && (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || !file.size || file.size > 5 * 1024 * 1024)) {
      setError('Выберите непустое изображение JPG, PNG или WebP размером до 5 МБ.')
      return
    }
    setBusy(true)
    try {
      let logoUrl: string | null = null
      if (file) {
        const body = new FormData()
        body.append('file', file)
        const { data } = await httpClient.post<{ url: string }>(`${API_URL}/upload/image`, body)
        logoUrl = data.url
      }
      await httpClient.patch<ClubBranding>(brandingUrl, { logoUrl })
      await query.refetch({ throwOnError: true })
    } catch (failure) {
      setError(toHttpError(failure).message)
    } finally {
      setBusy(false)
    }
  }

  return { query, url: getMediaUrl(query.data?.data.logoUrl), busy, error, save }
}

export function activeWorkPause(records: readonly Pick<VetRecord, 'workPauseUntil'>[], now: number) {
  let latest: string | undefined
  let deadline = now
  for (const { workPauseUntil } of records) {
    if (workPauseUntil && Date.parse(workPauseUntil) > deadline) {
      latest = workPauseUntil
      deadline = Date.parse(workPauseUntil)
    }
  }
  return latest
}

export function usePrintPassports(horseIds: string[], enabled: boolean) {
  const ids = horseIds.filter(isHorseUuid)
  return useCustom<Passport[]>({
    url: `${API_URL}/vet/horses`, method: 'get', errorNotification: false,
    queryOptions: {
      queryKey: ['vet-print-passports', ids],
      enabled: enabled && ids.length > 0,
      retry: false,
      queryFn: async ({ signal }) => {
        const passports: Passport[] = []
        for (let offset = 0; offset < ids.length; offset += 6) {
          const batch = await Promise.all(ids.slice(offset, offset + 6).map(async id => {
            const { data } = await httpClient.get<Passport>(`${API_URL}/vet/horses/${id}/passport`, { signal })
            if (data.horse?.id !== id) throw new Error('Веткарта получена для другой лошади')
            return data
          }))
          passports.push(...batch)
        }
        return { data: passports }
      },
    },
  }).query
}

export function usePrintOwnerContacts(ownerIds: string[], enabled: boolean) {
  const ids = [...new Set(ownerIds.filter(isHorseUuid))].sort()
  return useCustom<Record<string, PrintOwner>>({
    url: `${API_URL}/clients`, method: 'get', errorNotification: false,
    queryOptions: {
      queryKey: ['vet-print-owner-contacts', ids], enabled: enabled && ids.length > 0, retry: false,
      queryFn: async ({ signal }) => {
        const owners: Record<string, PrintOwner> = {}
        for (let offset = 0; offset < ids.length; offset += 6) {
          await Promise.all(ids.slice(offset, offset + 6).map(async id => {
            const { data } = await httpClient.get<PrintOwner>(`${API_URL}/clients/${id}`, { signal })
            owners[id] = { name: data.name, firstName: data.firstName, lastName: data.lastName, phone: data.phone }
          }))
        }
        return { data: owners }
      },
    },
  }).query
}

const pageSize = 100
export type PrintHorseOption = { value: string; label: string }

async function loadHorseOptions() {
  const options = new Map<string, PrintHorseOption>()
  for (let currentPage = 1; ; currentPage++) {
    const { data, total } = await dataProvider.getList<VetHorse>({ resource: 'horses', pagination: { currentPage, pageSize } })
    for (const horse of data) {
      if (isHorseUuid(horse.id)) options.set(horse.id, { value: horse.id, label: horse.name })
    }
    if (currentPage * pageSize >= total) return [...options.values()]
    if (!data.length) throw new Error('Список лошадей загружен не полностью')
  }
}

async function loadPausedHorseIds(signal: AbortSignal) {
  const ids = new Set<string>()
  const now = Date.now()
  for (let offset = 0; ; offset += pageSize) {
    const { data } = await httpClient.get<{ data: VetRecord[]; total: number }>(`${API_URL}/vet/records`, {
      params: { offset, limit: pageSize }, signal,
    })
    for (const record of data.data) {
      if (isHorseUuid(record.horseId) && activeWorkPause([record], now)) ids.add(record.horseId)
    }
    if (offset + pageSize >= data.total) return ids
    if (!data.data.length) throw new Error('Ветеринарные записи загружены не полностью')
  }
}

export function usePrintHorseSelection() {
  const { query: horses } = useCustom<PrintHorseOption[]>({
    url: `${API_URL}/horses`, method: 'get', errorNotification: false,
    queryOptions: {
      queryKey: ['vet-print-horse-options'], enabled: false, retry: false,
      queryFn: async () => ({ data: await loadHorseOptions() }),
    },
  })
  const { query: paused } = useCustom<Set<string>>({
    url: `${API_URL}/vet/records`, method: 'get', errorNotification: false,
    queryOptions: {
      queryKey: ['vet-print-active-work-pauses'], enabled: false, retry: false,
      queryFn: async ({ signal }) => ({ data: await loadPausedHorseIds(signal) }),
    },
  })
  return { horses, paused }
}
