import { HorseAnimalType } from '@prisma/client';

export function requiredHorseAnimalType(service?: { title?: string | null; name?: string | null } | null) {
  // Service names can contain Russian or English labels, including “пони-клуб”.
  return /(?:^|[^\p{L}\p{N}])(?:пони|pony|ponies)(?![\p{L}\p{N}])/iu.test(`${service?.title ?? ''} ${service?.name ?? ''}`)
    ? HorseAnimalType.PONY
    : undefined;
}
