import { isAdministrativeRole } from '../../administrativeRole'
import { LiveSearch } from '../../components/LiveSearch'
import { recordSuggestion } from '../../components/searchText'
import { List, useTable } from '@refinedev/antd'
import { usePermissions, type HttpError } from '@refinedev/core'
import { Button, Form, Tag } from 'antd'
import { Link } from 'react-router-dom'
import { getIdentity, type Role } from '../../authStorage'
import { usePermissions as useModules } from '../../modulePermissions'
import { ConfigurableTable } from '../../components/ConfigurableTable'
import { TelegramProfileLink } from '../../components/TelegramProfileLink'
import { VkAdminRecipient } from '../../components/VkProfileLink'

type User = { telegramUserId?: string | null; telegramUsername?: string | null; id: string; email: string; role: Role; createdAt: string; crmAccess?: boolean; vkId?: string | null; vkUserId?: string | null }
const roleColor: Record<Role, string> = { OWNER: 'gold', ADMIN: 'red', MANAGER: 'blue', TRAINER: 'green', GROOM: 'orange', VET: 'purple', OTHER: 'default', STABLE_WORKER: 'orange' }

export function UserList() {
  const { data: role } = usePermissions<Role>({})
  const modules = useModules()
  const canManage = isAdministrativeRole(role) && modules.canWrite('STAFF_PAYROLL')
  const ownEmail = getIdentity()?.email
  const canEditIdentity = (row: User) => canManage && (row.role !== 'OWNER' || (role === 'OWNER' && row.email === ownEmail))
  const { tableProps, searchFormProps, tableQuery } = useTable<User, HttpError, { q?: string }>({
    resource: 'users', pagination: { pageSize: 10 }, sorters: { mode: 'server' },
    onSearch: ({ q }) => [{ field: 'q', operator: 'contains', value: q?.trim() ?? '' }],
  })
  return <List title="Пользователи" canCreate={false}
    headerButtons={canManage ? <Link to="/users/new"><Button type="primary">Создать</Button></Link> : undefined}>
    <Form noValidate {...searchFormProps} layout="inline" style={{ marginBottom: 20 }}><Form.Item name="q"><LiveSearch loading={tableQuery.isFetching} suggestions={(tableProps.dataSource ?? []).flatMap(row => { const item = recordSuggestion(row); return item ? [item] : [] })} placeholder="Поиск по email" onSearch={() => searchFormProps.form?.submit()} /></Form.Item><Button htmlType="submit">Найти</Button></Form>
    <ConfigurableTable<User> storageKey="horse_crm_users_columns_v1" {...tableProps} rowKey="id" columns={[
      { key: 'email', fixed: 'left', width: 230, dataIndex: 'email', title: 'Email', sorter: true },
      { key: 'role', align: 'center', width: 130, dataIndex: 'role', title: 'Роль', sorter: true, render: (value: Role) => <Tag color={roleColor[value]}>{value}</Tag> },
      { key: 'crmAccess', width: 130, title: 'Доступ в CRM', render: (_, row) => row.crmAccess === undefined ? '—' : <Tag color={row.crmAccess ? 'green' : 'default'}>{row.crmAccess ? 'Включён' : 'Отключён'}</Tag> },
      { key: 'telegram', width: 240, title: 'Telegram', render: (_: unknown, row: User) => <TelegramProfileLink id={row.id} name={row.email} kind="user" role={isAdministrativeRole(row.role) ? 'admin' : row.role === 'TRAINER' ? 'trainer' : 'staff'} telegramUserId={row.telegramUserId} telegramUsername={row.telegramUsername} readOnly={!canEditIdentity(row)} /> },
      { key: 'createdAt', width: 160, dataIndex: 'createdAt', title: 'Дата создания', sorter: true, render: (value: string) => new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value)) },
      ...(canManage ? [{ key: 'actions', fixed: 'right' as const, width: 230, title: 'Действия', render: (_: unknown, row: User) => canEditIdentity(row) &&
        <VkAdminRecipient id={row.id} name={row.email} vkId={row.vkId} vkUserId={row.vkUserId} /> }] : []),
    ]} />
  </List>
}
