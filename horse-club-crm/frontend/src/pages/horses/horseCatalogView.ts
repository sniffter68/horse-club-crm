import type { Horse } from '../catalogs/types'
import type { DailyHorseWorkload } from '../schedule/types'

export type HorseCategory = 'all' | 'available' | 'rest' | 'health' | 'other'

export function horseCategory(horse: Horse): Exclude<HorseCategory, 'all'> {
  if (horse.deletedAt) return 'other'
  if (horse.status === 'quarantine' || horse.healthStatus === 'QUARANTINE' || horse.status === 'sick' || horse.healthStatus === 'TREATMENT' || horse.healthStatus === 'RETIRED') return 'health'
  if (horse.status === 'rest' || horse.isUnavailable === true) return 'rest'
  if (horse.status === 'active' || horse.isUnavailable === false) return 'available'
  return 'other'
}

export function validHorseWorkload(row?: DailyHorseWorkload): row is DailyHorseWorkload {
  return !!row && Number.isFinite(row.currentWorkloadMinutes) && row.currentWorkloadMinutes >= 0
    && Number.isFinite(row.maxDailyWorkloadMinutes) && row.maxDailyWorkloadMinutes >= 0
    && ['AVAILABLE', 'AT_LIMIT', 'OVERLOADED', 'UNAVAILABLE'].includes(row.status)
}

export function workloadDisplay(horse: Horse, row?: DailyHorseWorkload) {
  const limit = horse.maxDailyWorkloadMinutes ?? horse.maxDailyMinutes
  const rest = horse.requiredRestMinutes ?? horse.minRestMinutes
  if (!validHorseWorkload(row)) return { limit, rest, row: undefined, percent: undefined, remaining: undefined, unavailable: horseCategory(horse) !== 'available' }
  const unavailable = row.status === 'UNAVAILABLE' || horseCategory(horse) !== 'available'
  return { limit: row.maxDailyWorkloadMinutes, rest, row,
    percent: row.maxDailyWorkloadMinutes === 0 ? (row.currentWorkloadMinutes > 0 ? 100 : 0) : Math.min(100, 100 * row.currentWorkloadMinutes / row.maxDailyWorkloadMinutes),
    remaining: unavailable ? undefined : Math.max(0, row.maxDailyWorkloadMinutes - row.currentWorkloadMinutes), unavailable }
}
