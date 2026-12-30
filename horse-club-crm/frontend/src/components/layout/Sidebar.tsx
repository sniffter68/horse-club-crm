import { isAdministrativeRole } from '../../administrativeRole'
import { usePermissions as useModules, moduleForResource } from '../../modulePermissions'
import { useState, type ReactNode } from 'react'
import { useLogout, useMenu, usePermissions, type TreeMenuItem } from '@refinedev/core'
import type { Role } from '../../authStorage'
import {
  BulbOutlined,
  LogoutOutlined,
  MenuOutlined,
  MoonOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons'
import { Button, Drawer, Grid, Layout, Menu, type MenuProps } from 'antd'
import { Link, useLocation } from 'react-router-dom'
import { useRoleAccess } from '../../access'
import { ClubIcon, clubResourceIcon } from '../ClubIcon'
import { LeadNotifications } from '../LeadNotifications'
import { NewYearSidebar } from '../../seasonal/NewYearDecor'

function BrandMark({ collapsed = false }: { collapsed?: boolean }) {
  return <Link className={`sidebar-brand${collapsed ? ' sidebar-brand--collapsed' : ''}`} to="/" aria-label="Horse Club OS — главная">
    <span className="sidebar-brand__mark" aria-hidden="true"><ClubIcon name="horse" width={30} height={30} /></span>
    {!collapsed && <span className="sidebar-brand__text">Horse Club OS</span>}
  </Link>
}

function toMenuItems(resources: TreeMenuItem[]): NonNullable<MenuProps['items']> {
  return resources.map((item) => ({
    key: item.key,
    icon: clubResourceIcon(item.name) ? <ClubIcon name={clubResourceIcon(item.name)!} /> : item.icon ?? <UnorderedListOutlined />,
    label: item.route ? <Link to={item.route}>{item.label}</Link> : item.label,
    ...(item.children.length ? { children: toMenuItems(item.children) } : {}),
  }))
}

const menuCategories = [
  { key: 'category-lessons', label: 'Занятия', icon: <ClubIcon name="riding" />, resources: ['lessons', 'lesson-history'] },
  { key: 'category-clients', label: 'Клиенты и финансы', icon: <ClubIcon name="clients" />, resources: ['clients', 'memberships', 'pricing-plans', 'payments', 'debts', 'cash-desk', 'financial-reports'] },
  { key: 'category-horses', label: 'Лошади и постой', icon: <ClubIcon name="horse" />, resources: ['horses', 'stall-map', 'stalls', 'boarding-contracts'] },
  { key: 'category-vet', label: 'Ветеринария', icon: <ClubIcon name="veterinary" />, resources: ['vet', 'vet/procedures', 'vet/medications', 'vet-specialists', 'vet-print'] },
  { key: 'category-club', label: 'Клуб и команда', icon: <ClubIcon name="trainer" />, resources: ['staff', 'services', 'arenas'] },
  { key: 'category-admin', label: 'Администрирование', icon: <ClubIcon name="settings" />, resources: ['users', 'settings'] },
] as const

const categorizedResourceNames = new Set<string>(menuCategories.flatMap(category => [...category.resources]))

function toCategorizedMenuItems(resources: TreeMenuItem[], showTrainerCatalog: boolean): NonNullable<MenuProps['items']> {
  const result: NonNullable<MenuProps['items']> = []

  for (const category of menuCategories) {
    const categoryResources = resources.filter(item => category.resources.some(resourceName => resourceName === item.name))
    if (categoryResources.length) {
      result.push({ key: category.key, icon: category.icon, label: category.label, children: [...(category.key === 'category-club' && showTrainerCatalog && categoryResources.some(item => item.name === 'staff') ? [{ key: 'trainer-catalog', icon: <ClubIcon name="trainer" />, label: <Link to="/staff?role=TRAINER">Тренеры</Link> }] : []), ...toMenuItems(categoryResources)] })
    }
  }

  return result
}

export function Sidebar({ newYear = false, darkMode, onToggleTheme, mobileDashboard = false, mobileSchedule = false, mobileCash = false, mobileExtra, mobileTopExtra }: { newYear?: boolean; darkMode: boolean; onToggleTheme: () => void; mobileDashboard?: boolean; mobileSchedule?: boolean; mobileCash?: boolean; mobileExtra?: ReactNode; mobileTopExtra?: ReactNode }) {
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem('horsecrm.sidebar-collapsed') === 'true' } catch { return false }
  })
  const changeCollapsed = (value: boolean) => {
    setCollapsed(value)
    try { localStorage.setItem('horsecrm.sidebar-collapsed', String(value)) } catch { /* Storage may be disabled. */ }
  }
  const [mobileOpen, setMobileOpen] = useState(false)
  const screens = Grid.useBreakpoint()
  const { menuItems, selectedKey, defaultOpenKeys } = useMenu()
  const location = useLocation()
  const { mutate: logout, isPending } = useLogout()
  const { data: role } = usePermissions<Role>({})
  const { permissions } = useRoleAccess()
  const modules = useModules()
  const visibleMenuItems = menuItems.filter(item =>
    item.name !== 'horse-health-logs' &&
    (!moduleForResource(item.name) || modules.canRead(moduleForResource(item.name)!)) &&
    (item.name !== 'settings' || isAdministrativeRole(role) || role === 'MANAGER') &&
    (!['users','website'].includes(item.name) || isAdministrativeRole(role)) &&
    (item.name !== 'memberships' || role !== 'TRAINER') &&
    (item.name !== 'pricing-plans' || role !== 'TRAINER') &&
    (item.name !== 'cash-desk' || isAdministrativeRole(role) || role === 'MANAGER') &&
    (!['payments', 'debts'].includes(item.name) || isAdministrativeRole(role) || role === 'MANAGER') &&
    (item.name !== 'dashboard' || isAdministrativeRole(role) || role === 'MANAGER') &&
    (moduleForResource(item.name) !== 'VETERINARY' || permissions.healthRead) &&
    (!['stalls', 'stall-map', 'boarding-contracts'].includes(item.name) || permissions.boardingAccess) &&
    (item.name !== 'financial-reports' || permissions.financeRead),
  )
  const dashboardItems = visibleMenuItems.filter(item => item.name === 'dashboard')
  const uncategorizedItems = visibleMenuItems.filter(item => item.name !== 'dashboard' && !categorizedResourceNames.has(item.name))
  const showTrainerCatalog = isAdministrativeRole(role) || role === 'MANAGER'
  const locationParams = new URLSearchParams(location.search)
  const trainerSelected = showTrainerCatalog && location.pathname === '/staff' && (!locationParams.get('tab') || locationParams.get('tab') === 'employees') && locationParams.get('role') === 'TRAINER' && !locationParams.get('group') && visibleMenuItems.some(item => item.name === 'staff')
  const activeKey = trainerSelected ? 'trainer-catalog' : selectedKey
  const items: MenuProps['items'] = [
    ...toMenuItems(dashboardItems),
    ...toCategorizedMenuItems(visibleMenuItems, showTrainerCatalog),
    ...toMenuItems(uncategorizedItems),
    { key: 'logout', icon: <LogoutOutlined />, label: 'Выход', disabled: isPending, onClick: () => logout() },
  ]
  const selectedResource = visibleMenuItems.find(item => item.key === selectedKey || item.name === selectedKey)
  const selectedCategory = menuCategories.find(category =>
    category.resources.some(resourceName => resourceName === selectedResource?.name),
  )
  const initialOpenKeys = selectedCategory
    ? [...new Set([...defaultOpenKeys, selectedCategory.key])]
    : defaultOpenKeys
  if (!screens.lg) {
    const menuButton = <Button
        className="mobile-menu-button"
        type="primary"
        shape="round"
        size="large"
        icon={<MenuOutlined />}
        aria-label="Открыть меню навигации"
        onClick={() => setMobileOpen(true)}
      >
        Меню
      </Button>
    return <>
      {mobileDashboard || mobileSchedule || mobileCash ? <header className={`mobile-dashboard-topbar${mobileSchedule ? ' schedule-mobile-topbar' : ''}${mobileCash ? ' cash-v2-mobile-topbar' : ''}`}>
        <BrandMark />
        {!mobileSchedule && <LeadNotifications />}
        {mobileTopExtra && <div className="dashboard-mobile-payment">{mobileTopExtra}</div>}
        {menuButton}
      </header> : menuButton}
      <Drawer
        className="mobile-navigation-drawer"
        placement="left"
        width="min(86vw, 340px)"
        title={<div className="sidebar-title-row">
          <BrandMark />
          <Button type="text" shape="circle" icon={darkMode ? <BulbOutlined /> : <MoonOutlined />}
            aria-label={darkMode ? 'Включить светлую тему' : 'Включить тёмную тему'} onClick={onToggleTheme} />
        </div>}
        open={mobileOpen}
        onClose={() => setMobileOpen(false)}
        styles={{ body: { padding: 0 } }}
      >
        <Menu theme="dark" mode="inline" items={items} selectedKeys={[activeKey]} defaultOpenKeys={initialOpenKeys}
          onClick={() => setMobileOpen(false)} />
        {mobileExtra && <div className="schedule-mobile-menu-extra">{mobileExtra}</div>}
      </Drawer>
      {(mobileSchedule || mobileDashboard) && <nav className={mobileDashboard ? 'dashboard-mobile-bottom-nav' : 'schedule-mobile-bottom-nav'} aria-label="Быстрая навигация">{dashboardItems.length > 0 && <Link aria-current={mobileDashboard ? 'page' : undefined} to="/"><ClubIcon name="dashboard" /><span>Главная</span></Link>}
        {(mobileSchedule || visibleMenuItems.some(item => item.name === 'lessons' || item.name === 'schedule')) && <Link aria-current={mobileSchedule ? 'page' : undefined} to="/schedule"><ClubIcon name="calendar" /><span>Занятия</span></Link>}
        {visibleMenuItems.some(item => item.name === 'clients') && <Link to="/clients"><ClubIcon name="clients" /><span>Клиенты</span></Link>}
        <button type="button" onClick={() => setMobileOpen(true)}><MenuOutlined /><span>Ещё</span></button></nav>}
    </>
  }

  return (
    <Layout.Sider className="crm-sidebar" theme="dark" collapsible collapsed={collapsed} onCollapse={changeCollapsed}
      width={215} collapsedWidth={80} style={{ height: '100dvh', position: 'sticky', top: 0, flexShrink: 0 }}>
      <div className="sidebar-title-row sidebar-title-row--desktop">
        <BrandMark collapsed={collapsed} />
        <Button type="text" shape="circle" icon={darkMode ? <BulbOutlined /> : <MoonOutlined />}
          aria-label={darkMode ? 'Включить светлую тему' : 'Включить тёмную тему'} onClick={onToggleTheme} />
      </div>
      <Menu className="no-scrollbar" theme="dark" mode="inline" items={items} selectedKeys={[activeKey]} defaultOpenKeys={initialOpenKeys} style={{ flex: newYear && !collapsed ? '0 1 auto' : 1, overflowY: 'auto' }} />
      {newYear && !collapsed && <NewYearSidebar />}
    </Layout.Sider>
  )
}

