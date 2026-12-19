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
  if (isLoading) return null
  if (role === 'TRAINER') return location.pathname === '/trainer' ? <><DemoBanner />{children}</> : <Navigate to="/trainer" replace />
  const header = <div className={`cash-desk-header${mobileDashboard ? ' cash-desk-header--mobile-dashboard' : ''}`}>
    <CashboxHeaderWidget compact={mobileDashboard} />
    {!mobileDashboard && <LeadNotifications />}
    <CashDeskButton />
  </div>
  return <Layout className={`crm-app-layout${mobileDashboard ? ' crm-app-layout--mobile-dashboard' : ''}`} hasSider={!mobileDashboard}>
    <Sidebar darkMode={darkMode} onToggleTheme={onToggleTheme} mobileDashboard={mobileDashboard} />
    <Layout className="crm-workspace">
      <DemoBanner />
      {!mobileDashboard && header}
      <main className="crm-main">{mobileDashboard && header}{children}</main>
    </Layout>
  </Layout>
}
