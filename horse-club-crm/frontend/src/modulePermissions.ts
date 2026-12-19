import { createContext, useContext } from 'react'
import type { Role } from './authStorage'
export const systemModules = ['SCHEDULE', 'STABLES', 'VETERINARY', 'CASHBOX', 'STAFF_PAYROLL'] as const
export type SystemModule = typeof systemModules[number]
export type AccessLevel = 'FULL' | 'READ_ONLY' | 'HIDDEN'
export interface ModulePermission { module: SystemModule; isEnabled: boolean; accessLevel: AccessLevel }
export interface Snapshot { role: Role; modules: ModulePermission[] }
const resources: Record<string, SystemModule> = {
  trainer: 'SCHEDULE', dashboard: 'SCHEDULE', leads: 'SCHEDULE',
  clients: 'SCHEDULE', memberships: 'SCHEDULE', 'client-memberships': 'SCHEDULE',
  lessons: 'SCHEDULE', schedule: 'SCHEDULE', 'lesson-history': 'SCHEDULE', bookings: 'SCHEDULE',
  stalls: 'STABLES', stable: 'STABLES', 'stall-map': 'STABLES', 'boarding-contracts': 'STABLES', boarding: 'STABLES',
  vet: 'VETERINARY', 'horse-health-logs': 'VETERINARY',
  'vet/procedures': 'VETERINARY', 'vet/medications': 'VETERINARY', 'vet-procedures': 'VETERINARY', 'vet-medications': 'VETERINARY',
  'vet-specialists': 'VETERINARY', 'vet-print': 'VETERINARY',
  payments: 'CASHBOX', debts: 'CASHBOX', 'cash-desk': 'CASHBOX', 'financial-reports': 'CASHBOX', finance: 'CASHBOX',
  staff: 'STAFF_PAYROLL', payroll: 'STAFF_PAYROLL', shifts: 'STAFF_PAYROLL', users: 'STAFF_PAYROLL',
}
export const moduleForResource = (resource?: string) => resource ? resources[resource] : undefined
export interface PermissionsState {
  isEnabled: (module: SystemModule) => boolean;
  rateLimited?: boolean;
  loading: boolean; error: boolean; canRead: (module: SystemModule) => boolean;
  canWrite: (module: SystemModule) => boolean; refresh: () => Promise<unknown>;
}
export const PermissionsContext = createContext<PermissionsState>({ loading: true, error: false,
  isEnabled: () => false,
  canRead: () => false, canWrite: () => false, refresh: async () => {} })

export const usePermissions = () => useContext(PermissionsContext)
