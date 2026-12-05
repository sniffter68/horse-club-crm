import { isAdministrativeRole } from './administrativeRole'
import { usePermissions as useModules } from './modulePermissions'
import { useCallback, useEffect } from 'react'
import { useCustom, usePermissions, type HttpError } from '@refinedev/core'
import type { Role } from './authStorage'
import { API_URL } from './httpClient'

export interface RolePermissions {
  lessonCreateOwn: boolean; lessonCreateAny: boolean;
  horseReplaceOwn: boolean; horseReplaceAny: boolean; healthRead: boolean;
  healthWrite: boolean; financeRead: boolean; boardingAccess: boolean;
}
export interface AccessSnapshot { userId: string; trainerId: string | null; role: Role; permissions: RolePermissions }
export const fullAccess: RolePermissions = { lessonCreateOwn: true, lessonCreateAny: true, horseReplaceOwn: true, horseReplaceAny: true, healthRead: true, healthWrite: true, financeRead: true, boardingAccess: true }
const noAccess: RolePermissions = { lessonCreateOwn: false, lessonCreateAny: false, horseReplaceOwn: false, horseReplaceAny: false, healthRead: false, healthWrite: false, financeRead: false, boardingAccess: false }
export function mayReplaceHorse(role: Role | undefined, snapshot: AccessSnapshot | undefined, trainerId: string | undefined) {
  if (isAdministrativeRole(role) || role === 'MANAGER') return true
  return role === 'TRAINER' && snapshot?.role === role && (snapshot.permissions.horseReplaceAny
    || snapshot.permissions.horseReplaceOwn && Boolean(trainerId) && trainerId === (snapshot.trainerId ?? snapshot.userId))
}
export function useRoleAccess() {
  const modules = useModules()
  const { data: role } = usePermissions<Role>({})
  const { query } = useCustom<AccessSnapshot, HttpError>({ url: `${API_URL}/settings/access/me`, method: 'get', errorNotification: false,
    queryOptions: { enabled: role === 'TRAINER', staleTime: 15_000, retry: false, refetchOnWindowFocus: true } })
  const { refetch } = query
  useEffect(() => {
    const refresh = () => { if (role === 'TRAINER') void refetch() }
    window.addEventListener('role-access-changed', refresh)
    return () => window.removeEventListener('role-access-changed', refresh)
  }, [refetch, role])
  const snapshot = query.isError ? undefined : query.data?.data
  const base = role === 'VET' ? { ...noAccess, healthRead: true, healthWrite: true }
    : role === 'STABLE_WORKER' ? { ...noAccess, healthRead: true, boardingAccess: true }
    : isAdministrativeRole(role) || role === 'MANAGER' ? fullAccess : snapshot && snapshot.role === role ? snapshot.permissions : noAccess
  const permissions = { ...base, healthRead: base.healthRead && modules.canRead('VETERINARY'), healthWrite: base.healthWrite && modules.canWrite('VETERINARY'), financeRead: base.financeRead && modules.canRead('CASHBOX'), boardingAccess: base.boardingAccess && modules.canRead('STABLES') }
  const canReplaceHorse = useCallback((trainerId?: string) => modules.canWrite('SCHEDULE') && mayReplaceHorse(role, snapshot, trainerId), [role, snapshot, modules])
  const canWriteVetRecords = permissions.healthWrite && (isAdministrativeRole(role) || role === 'VET')
  return { role, snapshot, permissions, canWriteVetRecords, canReplaceHorse, loading: modules.loading || role === 'TRAINER' && query.isLoading, error: query.error, refresh: refetch }
}
