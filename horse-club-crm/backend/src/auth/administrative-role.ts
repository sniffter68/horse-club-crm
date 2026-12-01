import type { Role } from '@prisma/client';

export const administrativeRoles: Role[] = ['ADMIN', 'OWNER'];

export function isAdministrativeRole(role: Role | undefined): boolean {
  return role !== undefined && administrativeRoles.includes(role);
}
