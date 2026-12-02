import type { HorseAnimalType } from '../catalogs/types'

export const horseAnimalTypeLabels: Record<HorseAnimalType, string> = { HORSE: 'Лошадь', PONY: 'Пони' }

export function isPonyService(service?: { title?: string | null; name?: string | null } | null) {
  return /(?:^|[^\p{L}\p{N}])(?:пони|pony|ponies)(?![\p{L}\p{N}])/iu.test(`${service?.title ?? ''} ${service?.name ?? ''}`)
}
