import { PermissionsProvider, ModuleGuard } from './permissions'
import { CashDeskPage } from './pages/cash-desk'
import { StaffPage } from './pages/staff'
import { CashDeskProvider } from './pages/cash-desk/CashDeskPaymentModal'
import { lazy, Suspense, useEffect, useState } from 'react'
import { SettingsPage } from './pages/settings'
import { useNewYearTheme } from './seasonal/useNewYearTheme'
import { PermissionGate } from './components/PermissionGate'
import { FinancialReportsPage } from './pages/settings/FinancialReports'
import { ClientList } from './pages/clients/list'
import { ClientCreate } from './pages/clients/create'
import { ClientEdit } from './pages/clients/edit'
import { HorseList } from './pages/horses/list'
import { VetCalendarPage } from './pages/stable/vet'
import { VetCatalogPage } from './pages/stable/vet-catalog'
import { VetPrintPage } from './pages/stable/vet-print-page'
import { HorseCreate } from './pages/horses/create'
import { HorseEdit } from './pages/horses/edit'
import { ServiceList } from './pages/services/list'
import { ServiceCreate } from './pages/services/create'
import { ServiceEdit } from './pages/services/edit'
import { UserList } from './pages/users/list'
import { UserCreate } from './pages/users/create'
import { MembershipList } from './pages/memberships/list'
import { MembershipCreate } from './pages/memberships/create'
import { PricingPlanList } from './pages/pricing-plans/list'
import { PricingPlanCreate } from './pages/pricing-plans/create'
import { PricingPlanEdit } from './pages/pricing-plans/edit'
import { ArenaList } from './pages/arenas/list'
import { ArenaCreate } from './pages/arenas/create'
import { ArenaEdit } from './pages/arenas/edit'
import { HorseHealthLogList } from './pages/horse-health-logs/list'
import { HorseHealthLogCreate } from './pages/horse-health-logs/create'
import { HorseHealthLogEdit } from './pages/horse-health-logs/edit'
import { StallList } from './pages/stalls/list'
import { StallMap } from './pages/stalls/map'
import { StallCreate } from './pages/stalls/create'
import { StallEdit } from './pages/stalls/edit'
import { BoardingContractList } from './pages/boarding-contracts/list'
import { BoardingContractCreate } from './pages/boarding-contracts/create'
import { BoardingContractEdit } from './pages/boarding-contracts/edit'
import { DebtPage, PaymentList } from './pages/payments/list'
import { Authenticated, Refine, usePermissions, type ResourceProps } from '@refinedev/core'
import { ApiNotifications } from './components/ApiNotifications'
import { useApiNotificationProvider } from './useApiNotificationProvider'
import routerProvider, { CatchAllNavigate } from '@refinedev/react-router'
import { App as AntdApp, ConfigProvider, Result, Spin, theme as antdTheme } from 'antd'
import ruRU from 'antd/locale/ru_RU'
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom'
import { authProvider } from './authProvider'
import { dataProvider } from './dataProvider'
import { LoginPage } from './pages/login'
import { AppLayout } from './components/layout/AppLayout'
import { AdminDashboardPage } from './pages/workspace/AdminDashboard'
import { LeadsPage } from './pages/dashboard/LeadsPage'
import { TrainerBoardPage } from './pages/workspace/TrainerBoard'
import { LessonHistoryPage } from './pages/lesson-history'
import type { Role } from './authStorage'
import '@refinedev/antd/dist/reset.css'

const catalogs = [
  { name: 'clients', ListPage: ClientList, CreatePage: ClientCreate, EditPage: ClientEdit, label: 'Клиенты' },
  { name: 'horses', ListPage: HorseList, CreatePage: HorseCreate, EditPage: HorseEdit, label: 'Лошади' },
  { name: 'services', ListPage: ServiceList, CreatePage: ServiceCreate, EditPage: ServiceEdit, label: 'Услуги' },
  { name: 'arenas', ListPage: ArenaList, CreatePage: ArenaCreate, EditPage: ArenaEdit, label: 'Манежи' },
  { name: 'horse-health-logs', ListPage: HorseHealthLogList, CreatePage: HorseHealthLogCreate, EditPage: HorseHealthLogEdit, label: 'Журнал здоровья' },
  { name: 'stalls', ListPage: StallList, CreatePage: StallCreate, EditPage: StallEdit, label: 'Денники' },
  { name: 'boarding-contracts', ListPage: BoardingContractList, CreatePage: BoardingContractCreate, EditPage: BoardingContractEdit, label: 'Договоры постоя' },
] as const
const WebsitePage = lazy(() => import('./pages/website/WebsitePage').then(module => ({ default: module.WebsitePage })))
const SchedulePage = lazy(() => import('./pages/schedule').then(module => ({ default: module.SchedulePage })))
const THEME_STORAGE_KEY = 'horsecrm.color_mode'
const resources: ResourceProps[] = [
  { name: 'staff', list: '/staff', meta: { label: 'Персонал' } },
  { name: 'dashboard', list: '/', meta: { label: 'Дашборд' } },
  { name: 'stall-map', list: '/stable', meta: { label: 'Карта денников' } },
  { name: 'lessons', list: '/schedule', meta: { label: 'Расписание' } },
  { name: 'lesson-history', list: '/lesson-history', meta: { label: 'Журнал занятий' } },
  ...catalogs.map(({ name, label }) => ({ name, list: `/${name}`, create: `/${name}/new`, edit: `/${name}/edit/:id`, meta: { label } })),
  { name: 'settings', list: '/settings', meta: { label: 'Настройки' } },
  { name: 'website', list: '/website', meta: { label: 'Управление сайтом' } },
  { name: 'memberships', list: '/memberships', create: '/memberships/new', meta: { label: 'Абонементы' } },
  { name: 'pricing-plans', list: '/pricing-plans', create: '/pricing-plans/new', edit: '/pricing-plans/edit/:id', meta: { label: 'Тарифы' } },
  { name: 'users', list: '/users', create: '/users/new', meta: { label: 'Пользователи' } },
  { name: 'cash-desk', list: '/cash-desk', meta: { label: 'Касса' } },
  { name: 'payments', list: '/payments', meta: { label: 'Оплаты' } },
  { name: 'debts', list: '/debts', meta: { label: 'Задолженность' } },
  { name: 'vet', list: '/vet', meta: { label: 'Ветжурнал' } },
  { name: 'vet/procedures', list: '/vet-procedures', meta: { label: 'Процедуры' } },
  { name: 'vet/medications', list: '/vet-medications', meta: { label: 'Препараты' } },
  { name: 'vet-specialists', list: '/vet-specialists', meta: { label: 'Специалисты' } },
  { name: 'vet-print', list: '/vet-print', meta: { label: 'Печать бланков А4' } },
  { name: 'financial-reports', list: '/financial-reports', meta: { label: 'Финансовые отчёты' } },
]
function LoadingPage() {
  return <div className="loading-page"><Spin size="large" aria-label="Загрузка" /></div>
}
function DashboardRoute() {
  const { data: role, isLoading } = usePermissions<Role>({})
  if (isLoading) return <LoadingPage />
  if (role === 'STABLE_WORKER') return <Navigate to="/stable" replace />
  if (role === 'TRAINER') return <Navigate to="/trainer" replace />
  if (role === 'VET') return <Navigate to="/vet" replace />
  return <AdminDashboardPage />
}
export default function App() {
  const newYearTheme = useNewYearTheme()
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem(THEME_STORAGE_KEY) === 'dark')
  useEffect(() => {
    document.documentElement.dataset.theme = darkMode ? 'dark' : 'light'
    document.documentElement.style.colorScheme = darkMode ? 'dark' : 'light'
  }, [darkMode])
  const toggleTheme = () => setDarkMode(current => {
    const next = !current
    localStorage.setItem(THEME_STORAGE_KEY, next ? 'dark' : 'light')
    return next
  })

  const quietLuxuryTheme = {
    algorithm: darkMode ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
    token: {
      colorPrimary: '#241E1C',
      colorPrimaryHover: '#724C39',
      colorPrimaryActive: '#3A2F2B',
      colorLink: darkMode ? '#E4DAD0' : '#724C39',
      colorLinkHover: darkMode ? '#FAF7F2' : '#3A2F2B',
      colorInfo: '#724C39',
      colorSuccess: '#3E5F48',
      colorWarning: '#8C6527',
      colorError: '#8C3838',
      colorText: darkMode ? '#FAF7F2' : '#3A2F2B',
      colorTextSecondary: darkMode ? '#CBBFB6' : '#71645E',
      colorTextPlaceholder: darkMode ? '#AC9B90' : '#71645E',
      colorBgLayout: darkMode ? '#181311' : '#F7F4F0',
      colorBgContainer: darkMode ? '#241E1C' : '#FFFFFF',
      colorBgElevated: darkMode ? '#2D2522' : '#FFFFFF',
      colorBorder: darkMode ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.10)',
      colorBorderSecondary: darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)',
      borderRadius: 12,
      borderRadiusLG: 24,
      borderRadiusSM: 10,
      fontFamily: 'var(--crm-font-body)',
      fontFamilyCode: '"SFMono-Regular", Consolas, "Liberation Mono", monospace',
      controlHeight: 40,
      controlOutline: 'rgba(114, 76, 57, 0.22)',
      boxShadowSecondary: 'var(--crm-shadow-card-hover)',
    },
    components: {
      Tabs: {
        itemSelectedColor: darkMode ? '#FAF7F2' : '#241E1C',
        inkBarColor: darkMode ? '#CBBFB6' : '#241E1C',
      },
      Button: {
        primaryShadow: '0 8px 20px rgba(36, 30, 28, 0.16)',
        defaultBg: darkMode ? '#2D2522' : '#FFFFFF',
        defaultBorderColor: darkMode ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.10)',
        defaultColor: darkMode ? '#FAF7F2' : '#3A2F2B',
        borderRadius: 12,
      },
      Card: { borderRadiusLG: 24 },
      Layout: {
        bodyBg: darkMode ? '#181311' : '#F7F4F0',
        headerBg: darkMode ? '#181311' : '#F7F4F0',
        siderBg: '#241E1C',
      },
      Table: {
        headerBg: darkMode ? '#2D2522' : '#F3EFEA',
        headerColor: darkMode ? '#FAF7F2' : '#3A2F2B',
        rowHoverBg: darkMode ? '#302724' : '#FAF8F5',
        borderColor: darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)',
      },
      Drawer: { colorBgElevated: darkMode ? '#241E1C' : '#FFFFFF' },
      Menu: {
        darkItemBg: '#241E1C',
        darkSubMenuItemBg: '#1D1817',
        darkItemColor: '#FAF7F2',
        darkItemSelectedBg: 'rgba(255,255,255,0.15)',
        darkItemSelectedColor: '#E4DAD0',
        darkItemHoverBg: 'rgba(255,255,255,0.09)',
        darkItemHoverColor: '#FFFFFF',
      },
    },
  }

  return (
    <BrowserRouter>
      <ConfigProvider locale={ruRU} theme={quietLuxuryTheme}>
        <AntdApp>
          <ApiNotifications />
          <Refine dataProvider={dataProvider} authProvider={authProvider} routerProvider={routerProvider}
            notificationProvider={useApiNotificationProvider} resources={resources}
            options={{ syncWithLocation: true, disableTelemetry: true }}>
            <Routes>
              <Route element={<Authenticated key="private" fallback={<CatchAllNavigate to="/login" />} loading={<LoadingPage />}>
                <PermissionsProvider><CashDeskProvider><AppLayout darkMode={darkMode} onToggleTheme={toggleTheme} newYear={newYearTheme.enabled}><ModuleGuard><Outlet /></ModuleGuard></AppLayout></CashDeskProvider></PermissionsProvider>
              </Authenticated>}>
                <Route index element={<DashboardRoute />} />
                <Route path="dashboard" element={<DashboardRoute />} />
                <Route path="leads" element={<LeadsPage />} />
                <Route path="boarding" element={<Navigate to="/boarding-contracts" replace />} />
                <Route path="shifts" element={<Navigate to="/staff?tab=shifts" replace />} />
                <Route path="trainer" element={<TrainerBoardPage />} />
                {catalogs.map(({ name, ListPage, CreatePage, EditPage }) => (
                  <Route key={name} path={name}>
                    <Route index element={name === 'horse-health-logs' || name === 'boarding-contracts' || name === 'stalls' ? <PermissionGate permission={name === 'horse-health-logs' ? 'healthRead' : 'boardingAccess'}><ListPage /></PermissionGate> : <ListPage />} />
                    <Route path="new" element={name === 'horse-health-logs' ? <PermissionGate permission="healthWrite"><CreatePage /></PermissionGate> : <CreatePage />} />
                    <Route path="edit/:id" element={name === 'horse-health-logs' ? <PermissionGate permission="healthWrite"><EditPage /></PermissionGate> : <EditPage />} />
                  </Route>
                ))}
                <Route path="schedule" element={<Suspense fallback={<LoadingPage />}><SchedulePage /></Suspense>} />
                <Route path="lesson-history" element={<LessonHistoryPage />} />
                <Route path="website" element={<Suspense fallback={<LoadingPage />}><WebsitePage /></Suspense>} />
                <Route path="settings" element={<SettingsPage newYear={newYearTheme.enabled} onNewYearChange={newYearTheme.change} storageUnavailable={newYearTheme.storageUnavailable} />} />
                <Route path="memberships"><Route index element={<MembershipList />} /><Route path="new" element={<MembershipCreate />} /></Route>
                <Route path="pricing-plans"><Route index element={<PricingPlanList />} /><Route path="new" element={<PricingPlanCreate />} /><Route path="edit/:id" element={<PricingPlanEdit />} /></Route>
                <Route path="users"><Route index element={<UserList />} /><Route path="new" element={<UserCreate />} /></Route>
                <Route path="cash-desk" element={<CashDeskPage />} />
                <Route path="staff" element={<StaffPage />} />
                <Route path="trainers/*" element={<Navigate to="/staff?role=TRAINER" replace />} />
                <Route path="payments" element={<PaymentList />} />
                <Route path="debts" element={<DebtPage />} />
                <Route path="financial-reports" element={<PermissionGate permission="financeRead"><FinancialReportsPage /></PermissionGate>} />
                <Route path="finance" element={<PermissionGate permission="financeRead"><FinancialReportsPage /></PermissionGate>} />
                <Route path="vet" element={<VetCalendarPage />} />
                <Route path="vet-procedures" element={<VetCatalogPage key="procedures" resource="vet/procedures" />} />
                <Route path="vet-medications" element={<VetCatalogPage key="medications" resource="vet/medications" />} />
                <Route path="vet-specialists" element={<VetCatalogPage key="specialists" resource="vet-specialists" />} />
                <Route path="vet-print" element={<VetPrintPage />} />
                <Route path="stable" element={<PermissionGate permission="boardingAccess"><StallMap /></PermissionGate>} />
                <Route path="*" element={<Result status="404" title="404" subTitle="Страница не найдена" />} />
              </Route>
              <Route element={<Authenticated key="public" fallback={<Outlet />} loading={<LoadingPage />}><Navigate to="/" replace /></Authenticated>}>
                <Route path="login" element={<LoginPage />} />
              </Route>
            </Routes>
          </Refine>
        </AntdApp>
      </ConfigProvider>
    </BrowserRouter>
  )
}

