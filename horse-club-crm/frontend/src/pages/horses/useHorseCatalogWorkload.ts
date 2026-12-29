import { useCallback, useEffect, useState } from 'react'
import { DateTime } from 'luxon'
import { useOnError, type HttpError } from '@refinedev/core'
import { usePermissions } from '../../modulePermissions'
import { useCatalogPermissions } from '../catalogs/permissions'
import { CLUB_TIME_ZONE } from '../schedule/time'
import { useHorseWorkloads } from '../schedule/useHorseWorkloads'

export const todayInClub = () => DateTime.now().setZone(CLUB_TIME_ZONE).toISODate() ?? ''
export function useHorseCatalogWorkload(date: string) {
  const { role } = useCatalogPermissions('horses')
  const modules = usePermissions()
  const enabled = !!role && ['ADMIN', 'MANAGER', 'TRAINER', 'OWNER'].includes(role) && modules.canRead('SCHEDULE')
  const { mutate: onError } = useOnError()
  const report = useCallback((cause: unknown) => onError(cause as HttpError), [onError])
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision(value => value + 1), [])
  useEffect(() => {
    window.addEventListener('horse-status-changed', refresh)
    window.addEventListener('horse-assignment-changed', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      window.removeEventListener('horse-status-changed', refresh)
      window.removeEventListener('horse-assignment-changed', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [refresh])
  const workload = useHorseWorkloads(enabled ? [date] : [], revision, report)
  return { ...workload, enabled, refresh, revision, rows: workload.byDate[date] ?? [] }
}
