import { isAdministrativeRole } from '../../administrativeRole'
import { ClubPaymentSettings } from './ClubPaymentSettings'
import { usePermissions } from '@refinedev/core'
import { Tabs } from 'antd'
import { useSearchParams } from 'react-router-dom'
import type { Role } from '../../authStorage'
import { ModulesSettings } from './Modules'
import { RoleAccessPage } from './RoleAccess'
import { OperationalReset } from './OperationalReset'
import { VkIntegration } from './VkIntegration'
import { ClubScheduleSettings } from './ClubScheduleSettings'
import { ClubNotificationsSettings } from './ClubNotificationsSettings'
import { ClubBrandingSettings } from './ClubBrandingSettings'
import { ThemeSettings } from './ThemeSettings'

export function SettingsPage({ newYear, onNewYearChange, storageUnavailable }: { newYear: boolean; onNewYearChange: (enabled: boolean) => void; storageUnavailable: boolean }) {
  const { data: role } = usePermissions<Role>({})
  const [params, setParams] = useSearchParams()
  return <Tabs activeKey={params.get('tab') ?? 'schedule'} onChange={tab => setParams({ tab })} items={[
    { key: 'schedule', label: 'Режим работы', children: <ClubScheduleSettings /> },
    ...(isAdministrativeRole(role) ? [{ key: 'branding', label: 'Логотип клуба', children: <ClubBrandingSettings /> }] : []),
    ...((isAdministrativeRole(role) || role === 'MANAGER') ? [{ key: 'payment-methods', label: 'Способы оплаты', children: <ClubPaymentSettings /> }] : []),
    ...((isAdministrativeRole(role) || role === 'MANAGER') ? [{ key: 'notifications', label: 'Уведомления', children: <ClubNotificationsSettings /> }] : []),
    ...(isAdministrativeRole(role) ? [{ key: 'vk', label: 'Интеграция VK', children: <VkIntegration /> }] : []),
    { key: 'themes', label: 'Темы', children: <ThemeSettings enabled={newYear} onChange={onNewYearChange} storageUnavailable={storageUnavailable} /> },
    ...(isAdministrativeRole(role) ? [{ key: 'reset', label: 'Очистка тестовых данных', children: <OperationalReset /> }] : []),
    ...(isAdministrativeRole(role) ? [{ key: 'modules', label: 'Модули и права доступа', children: <ModulesSettings /> }, { key: 'roles', label: 'Роли и доступ', children: <RoleAccessPage /> }] : []),
  ]} />
}
