import { useLayoutEffect, type ReactNode } from 'react'
import { DemoBanner } from '../../demo'
import { ConfigProvider, Grid, Layout, type ThemeConfig } from 'antd'
import { Sidebar } from './Sidebar'
import { usePermissions } from '@refinedev/core'
import { Navigate, useLocation } from 'react-router-dom'
import type { Role } from '../../authStorage'
import { CashboxHeaderWidget } from '../CashboxHeaderWidget'
import { LeadNotifications } from '../LeadNotifications'
import { CashDeskButton } from '../../pages/cash-desk/CashDeskPaymentModal'
import { NewYearBadge, NewYearGarland, NewYearGreeting } from '../../seasonal/NewYearDecor'

function seasonalTheme(darkMode: boolean): ThemeConfig {
  const surface = darkMode ? '#24342d' : '#FFFFFF'
  const background = darkMode ? '#17231e' : '#F5F5EE'
  return { token: { colorPrimary:'#315447', colorPrimaryHover:'#42634a', colorPrimaryActive:'#284535', colorBgLayout:background, colorBgContainer:surface, colorBgElevated:surface, controlOutline:'rgba(66,99,74,0.28)' }, components: { Layout: {bodyBg:background, headerBg:background, siderBg:'#203e33'}, Menu: {darkItemBg:'#203e33',darkSubMenuItemBg:'#19382d',darkItemSelectedBg:'#3d5d4d',darkItemSelectedColor:'#fff9e8'}, Tabs:{itemSelectedColor:darkMode?'#d8ecd9':'#315447',inkBarColor:darkMode?'#a2c2a8':'#315447'}, Drawer:{colorBgElevated:surface} } }
}

export function AppLayout({ children, darkMode, onToggleTheme, newYear = false }: {
  children: ReactNode; darkMode: boolean; onToggleTheme: () => void; newYear?: boolean
}) {
  const { data: role, isLoading } = usePermissions<Role>({})
  const location = useLocation()
  const screens = Grid.useBreakpoint()
  const dashboardPage = /^\/(?:dashboard\/?)?$/.test(location.pathname)
  const mobileDashboard = screens.md === false && dashboardPage
  const seasonal = newYear && !isLoading && role !== 'TRAINER'
  useLayoutEffect(() => {
    if (!seasonal) return
    document.documentElement.dataset.seasonal = 'new-year'
    return () => { delete document.documentElement.dataset.seasonal }
  }, [seasonal])
  const schedulePage = /^\/schedule\/?$/.test(location.pathname)
  const mobileSchedule = screens.md === false && schedulePage
  const mobileCash = screens.md === false && /^\/cash-desk\/?$/.test(location.pathname)
  if (isLoading) return null
  if (role === 'TRAINER') return location.pathname === '/trainer' ? <><DemoBanner />{children}</> : <Navigate to="/trainer" replace />
  const header = <div className={`cash-desk-header${mobileDashboard ? ' cash-desk-header--mobile-dashboard' : ''}`}>
    <CashboxHeaderWidget compact={mobileDashboard} />
    {seasonal && !mobileDashboard && !mobileCash && !mobileSchedule && <NewYearBadge />}
    {!mobileDashboard && !mobileCash && <LeadNotifications />}
    {!mobileDashboard && <CashDeskButton />}
  </div>
  return <ConfigProvider theme={seasonal ? seasonalTheme(darkMode) : undefined}><Layout className={`crm-app-layout${mobileDashboard ? ' crm-app-layout--mobile-dashboard' : ''}${schedulePage ? ' crm-app-layout--schedule' : ''}${mobileSchedule ? ' crm-app-layout--mobile-schedule' : ''}${mobileCash ? ' crm-app-layout--mobile-cash' : ''}`} hasSider={!mobileDashboard && !mobileSchedule && !mobileCash}>
    <Sidebar newYear={seasonal} darkMode={darkMode} onToggleTheme={onToggleTheme} mobileDashboard={mobileDashboard} mobileSchedule={mobileSchedule} mobileCash={mobileCash} mobileExtra={mobileSchedule ? header : undefined} mobileTopExtra={mobileDashboard ? <CashDeskButton /> : undefined} />
    <Layout className="crm-workspace">
      <DemoBanner />
      {!mobileDashboard && !mobileSchedule && header}
      {seasonal && !mobileDashboard && !mobileSchedule && !mobileCash && <NewYearGarland />}
      <main className="crm-main">{seasonal && dashboardPage && <NewYearGreeting compact={mobileDashboard} />}{mobileDashboard && header}{children}</main>
    </Layout>
  </Layout></ConfigProvider>
}
