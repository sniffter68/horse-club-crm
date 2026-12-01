export function isAdministrativeRole(role: unknown): boolean {
  return role === 'ADMIN' || role === 'OWNER'
}
