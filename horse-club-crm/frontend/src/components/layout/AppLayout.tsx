import type { ReactNode } from 'react'
import { DemoBanner } from '../../demo'
import { Grid, Layout } from 'antd'
import { Sidebar } from './Sidebar'
import { usePermissions } from '@refinedev/core'
import { Navigate, useLocation } from 'react-router-dom'
import type { Role } from '../../authStorage'
import { CashboxHeaderWidget } from '../CashboxHeaderWidget'
import { LeadNotifications } from '../LeadNotifications'
import { CashDeskButton } from '../../pages/cash-desk/CashDeskPaymentModal'

export function AppLayout({ children, darkMode, onToggleTheme }: {
  children: ReactNode; darkMode: boolean; onToggleTheme: () => void
}) {
  const { data: role, isLoading } = usePermissions<Role>({})
  const location = useLocation()
  const screens = Grid.useBreakpoint()
  const mobileDashboard = screens.md === false && /^\/(?:dashboard\/?)?$/.test(location.pathname)
  const schedulePage = /^\/schedule\/?$/.test(location.pathname)
  const mobileSchedule = screens.md === false && schedulePage
  const mobileCash = screens.md === false && /^\/cash-desk\/?$/.test(location.pathname)
  if (isLoading) return null
  if (role === 'TRAINER') return location.pathname === '/trainer' ? <><DemoBanner />{children}</> : <Navigate to="/trainer" replace />
  const header = <div className={`cash-desk-header${mobileDashboard ? ' cash-desk-header--mobile-dashboard' : ''}`}>
    <CashboxHeaderWidget compact={mobileDashboard} />
    {!mobileDashboard && !mobileCash && <LeadNotifications />}
    {!mobileDashboard && <CashDeskButton />}
  </div>
  return <Layout className={`crm-app-layout${mobileDashboard ? ' crm-app-layout--mobile-dashboard' : ''}${schedulePage ? ' crm-app-layout--schedule' : ''}${mobileSchedule ? ' crm-app-layout--mobile-schedule' : ''}${mobileCash ? ' crm-app-layout--mobile-cash' : ''}`} hasSider={!mobileDashboard && !mobileSchedule && !mobileCash}>
    <Sidebar darkMode={darkMode} onToggleTheme={onToggleTheme} mobileDashboard={mobileDashboard} mobileSchedule={mobileSchedule} mobileCash={mobileCash} mobileExtra={mobileSchedule ? header : undefined} mobileTopExtra={mobileDashboard ? <CashDeskButton /> : undefined} />
    <Layout className="crm-workspace">
      <DemoBanner />
      {!mobileDashboard && !mobileSchedule && header}
      <main className="crm-main">{mobileDashboard && header}{children}</main>
    </Layout>
  </Layout>
}
