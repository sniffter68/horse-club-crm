import type { Role } from '@prisma/client';

export function isAdministrativeRole(role: Role | undefined): boolean {
  return role === 'ADMIN' || role === 'OWNER';
}
