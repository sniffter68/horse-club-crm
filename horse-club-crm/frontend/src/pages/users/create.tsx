import { isAdministrativeRole } from '../../administrativeRole'
import { usePermissions, type BaseRecord } from '@refinedev/core'
import { Form, Input, Result, Select, Spin } from 'antd'
import type { Role } from '../../authStorage'
import { CatalogForm } from '../catalogs/shared'

type UserValues = { email: string; password: string; role: Role }
export function UserCreate() {
  const { data: actorRole, isLoading } = usePermissions<Role>({})
  if (isLoading) return <Spin />
  if (!isAdministrativeRole(actorRole)) return <Result status="403" title="Недостаточно прав" />
  return <CatalogForm<BaseRecord, UserValues> resource="users" action="create" title="Новый пользователь">
      <Form.Item name="email" label="Email" rules={[{ required: true, type: 'email' }]}><Input /></Form.Item>
      <Form.Item name="password" label="Пароль" rules={[{ required: true, min: 12, message: 'Минимум 12 символов' }]}><Input.Password autoComplete="new-password" /></Form.Item>
      <Form.Item name="role" label="Роль" rules={[{ required: true }]}><Select aria-label="Роль" options={['ADMIN', 'MANAGER', 'TRAINER', 'STABLE_WORKER'].map(value => ({ value, label: value }))} /></Form.Item>
  </CatalogForm>
}
