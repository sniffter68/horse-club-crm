import { isAdministrativeRole } from './administrative-role';
import { ForbiddenException } from '@nestjs/common';
import type { Role } from '@prisma/client';
import type { AuthUser } from './auth.types';

export interface RolePermissions {
  lessonCreateOwn: boolean; lessonCreateAny: boolean;
  horseReplaceOwn: boolean; horseReplaceAny: boolean;
  healthRead: boolean; healthWrite: boolean; financeRead: boolean; boardingAccess: boolean;
}
export const defaultRolePermissions = (role: Role): RolePermissions => ({
  lessonCreateOwn: role !== 'STABLE_WORKER', lessonCreateAny: role !== 'STABLE_WORKER',
  horseReplaceOwn: role !== 'STABLE_WORKER', horseReplaceAny: (isAdministrativeRole(role) || role === 'MANAGER'), healthRead: true,
  healthWrite: (isAdministrativeRole(role) || role === 'MANAGER' || role === 'VET'), financeRead: (isAdministrativeRole(role) || role === 'MANAGER'), boardingAccess: true,
});
export function assertHorseReplacement(user: AuthUser, trainerId: string | null, permissions: RolePermissions) {
  if (!user) throw new ForbiddenException('Недостаточно прав для замены лошади');
  if (isAdministrativeRole(user.role) || user.role === 'MANAGER') return;
  if (user.role === 'TRAINER' && trainerId && (permissions.horseReplaceAny || permissions.horseReplaceOwn && (user.trainerId ?? user.id) === trainerId)) return;
  throw new ForbiddenException('Вы можете заменять лошадей только в своих занятиях');
}
