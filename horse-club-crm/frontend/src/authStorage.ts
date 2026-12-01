export type Role = 'OWNER' | 'ADMIN' | 'MANAGER' | 'TRAINER' | 'STABLE_WORKER' | 'GROOM' | 'VET' | 'OTHER'
export interface Identity { email: string; role: Role }
const keys = { token: 'horsecrm.access_token', role: 'horsecrm.role', email: 'horsecrm.email' }
export function isRole(value: unknown): value is Role {
  return value === 'OWNER' || value === 'ADMIN' || value === 'MANAGER' || value === 'TRAINER' || value === 'STABLE_WORKER' || value === 'GROOM' || value === 'VET' || value === 'OTHER'
}
export function getToken(): string | null {
  const value = localStorage.getItem(keys.token)
  if (value !== 'cookie-session') return null
  return value
}
export function getIdentity(): Identity | null {
  const role = localStorage.getItem(keys.role)
  const email = localStorage.getItem(keys.email)
  return getToken() && email && isRole(role) ? { email, role } : null
}
export function clearSession(): void {
  Object.values(keys).forEach((key) => localStorage.removeItem(key))
}
export function saveSession(_token: string, identity: Identity): void {
  try {
    localStorage.setItem(keys.email, identity.email)
    localStorage.setItem(keys.role, identity.role)
    localStorage.setItem(keys.token, 'cookie-session')
  } catch (error) {
    clearSession()
    throw error
  }
}
