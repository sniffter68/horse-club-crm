import { LiveSearch } from '../../components/LiveSearch'
import { MobileFilterPanel } from '../../components/MobileFilterPanel'
import { TrainerCatalog } from './TrainerCatalog'
import { ClubHeading } from '../../components/ClubHeading'
import { isAdministrativeRole } from '../../administrativeRole'
import { useFinancialPeriods } from '../../financialPeriods'
import { trainerRateLabel } from './trainerRate'
import { trainerServiceSettings } from './specialization'
import { TrainerStatements } from './TrainerStatements'
import { CrmAccessToggle } from './CrmAccessToggle'
import { EditOutlined, LockOutlined, PlusOutlined } from '@ant-design/icons'
import { usePermissions as useModules } from '../../modulePermissions'
import { useEffect, useRef, useState } from 'react'
import { usePermissions, useOnError } from '@refinedev/core'
import { Alert, App, Button, Card, Collapse, DatePicker, Empty, Grid, Pagination, Segmented, Select, Space, Spin, Tabs, Tag, Tooltip, Typography } from 'antd'
import { useSearchParams } from 'react-router-dom'
import dayjs from 'dayjs'
import ruDatePicker from 'antd/es/date-picker/locale/ru_RU'
import { DateTime } from 'luxon'
import { getIdentity, type Role } from '../../authStorage'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { ResponsiveTable } from '../../components/ResponsiveTable'
import { ConfigurableTable, TableCellText } from '../../components/ConfigurableTable'
import { currency } from '../cash-desk/shared'
import { AdjustmentModal, PayoutModal, ProfileModal, ShiftModal } from './forms'
import { paidPeriodFor, staffRoles, type PaidPeriod, type PayrollStatement, type PageData, type Payroll, type Shift, type Staff } from './types'
import './staff.css'
import { isUuid } from '../../uuid'
import { WeekTemplateDrawer } from './WeekTemplateDrawer'
import { shiftLabel, shiftInterval, shiftColor } from './types'

const validDate = (value: string | null, fallback: string) => value && /^\d{4}-\d{2}-\d{2}$/.test(value) && DateTime.fromISO(value).isValid ? value : fallback

export function StaffPage() {
  const financial = useFinancialPeriods()
  const { data: role, isLoading: roleLoading } = usePermissions<Role>({})
  const modules = useModules()
  const canManage = modules.canWrite('STAFF_PAYROLL') && (isAdministrativeRole(role) || role === 'MANAGER')
  const email = getIdentity()?.email
  const canEditStaff = (person: Staff) => canManage && (
    person.user?.role === 'OWNER' ? role === 'OWNER' && !!email && person.user.email === email
      : person.user?.role !== 'ADMIN' || isAdministrativeRole(role)
  )
  const canPay = canManage && (role === 'OWNER' || role === 'ADMIN') && modules.canWrite('CASHBOX')
  const { modal, message } = App.useApp()
  const { mutate: authError } = useOnError()
  const screens = Grid.useBreakpoint()
  const [params, setParams] = useSearchParams()
  const now = DateTime.now().setZone('Europe/Moscow')
  const month = validDate(`${params.get('month') ?? now.toFormat('yyyy-MM')}-01`, now.startOf('month').toISODate()!)
  const from = validDate(params.get('from'), now.startOf('month').toISODate()!)
  const to = validDate(params.get('to'), now.endOf('month').toISODate()!)
  const canViewTrainers = isAdministrativeRole(role) || role === 'MANAGER'
  const rawTab = params.get('tab') ?? 'employees'
  const tab = rawTab === 'trainers' || rawTab === 'rates' || rawTab === 'statements' ? 'payroll'
    : ['employees', 'shifts', 'payroll'].includes(rawTab) ? rawTab : 'shifts'
  const roleFilter = params.get('role') || undefined
  const group = params.get('group')
  const staffGroup = group === 'stable' || group === 'administration' ? group : undefined
  const quickFilter = staffGroup ?? roleFilter ?? ''
  const activity = params.get('activity') || undefined
  const duty = params.get('duty') || undefined
  const selectedDay = params.get('day')
  const mobileDay = selectedDay?.startsWith(month.slice(0, 7)) ? validDate(selectedDay, month) : undefined
  const payrollStaffParam = params.get('staffId')
  const payrollStaffId = payrollStaffParam && isUuid(payrollStaffParam) ? payrollStaffParam : undefined
  const rawPage = Number(params.get('page') ?? 1)
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1
  const update = (values: Record<string, string>) => setParams(current => {
    const next = new URLSearchParams(current)
    Object.entries(values).forEach(([key, value]) => next.set(key, value))
    return next
  })
  const trainerView = tab === 'employees' && roleFilter === 'TRAINER' && !staffGroup && canViewTrainers
  const [trainerSearch, setTrainerSearch] = useState('')
  const [trainerQuery, setTrainerQuery] = useState('')
  const [selectedTrainerId, setSelectedTrainerId] = useState<string>()
  const q = trainerView ? trainerQuery || undefined : undefined
  const [trainerLayout, setTrainerLayout] = useState<'cards' | 'table'>('cards')
  const showTrainerCards = trainerView && trainerLayout === 'cards'
  const [staff, setStaff] = useState<Staff[]>([])
  const [shifts, setShifts] = useState<Shift[]>([])
  const [payroll, setPayroll] = useState<Payroll[]>([])
  const [paidPeriods, setPaidPeriods] = useState<PaidPeriod[]>([])
  const [reopenError, setReopenError] = useState<string>()
  const [statements, setStatements] = useState<PayrollStatement[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string>()
  const [version, refresh] = useState(0)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const [profileModal, setProfileModal] = useState<Staff | 'new'>()
  const [shiftModal, setShiftModal] = useState<Shift | { date: string; staffId?: string }>()
  const [templateOpen, setTemplateOpen] = useState(false)
  const [adjustment, setAdjustment] = useState<Payroll>()
  const [payout, setPayout] = useState<Payroll>()
  useEffect(() => {
    if (roleLoading) return
    const controller = new AbortController()
    const load = async () => {
      await Promise.resolve()
      if (controller.signal.aborted) return
      setLoading(true); setError(undefined)
      if (tab === 'payroll') {
        const response = await httpClient.get<PageData<Payroll>>(`${API_URL}/payroll/calculate`, { params: { from, to, page, pageSize: 10, staffId: payrollStaffId }, signal: controller.signal })
        if (controller.signal.aborted) return
        setPayroll(response.data.data); setTotal(response.data.total)
        const history = await httpClient.get<PageData<PayrollStatement>>(`${API_URL}/payroll/calculations`, { params: { page: 1, pageSize: 100 }, signal: controller.signal })
        if (controller.signal.aborted) return
        setStatements(history.data.data)
        if (page > Math.max(1, Math.ceil(response.data.total / 10))) setParams(current => { const next = new URLSearchParams(current); next.set('page', '1'); return next })
      } else {
        const response = await httpClient.get<PageData<Staff>>(`${API_URL}/staff`, { params: { page, pageSize: 10, ...(tab === 'employees' ? { role: roleFilter, group: staffGroup, activity, duty, q } : {}) }, signal: controller.signal })
        if (controller.signal.aborted) return
        const people = response.data.data
        if (tab === 'shifts') {
          const end = DateTime.fromISO(month).endOf('month').toISODate()
          const results = await Promise.all(people.map(person => httpClient.get<PageData<Shift>>(`${API_URL}/staff/shifts`, { params: { staffId: person.id, from: month, to: end, pageSize: 100 }, signal: controller.signal })))
          if (controller.signal.aborted) return
          const periods = await Promise.all(people.map(person => {
            if (!isUuid(person.id)) throw new Error('Некорректный идентификатор сотрудника')
            return httpClient.get<PaidPeriod[]>(`${API_URL}/staff/${person.id}/paid-periods`, { signal: controller.signal })
          }))
          if (controller.signal.aborted) return
          setPaidPeriods(periods.flatMap(result => result.data))
          setShifts(results.flatMap(result => result.data.data))
        }
        setStaff(people); setTotal(response.data.total)
        if (page > Math.max(1, Math.ceil(response.data.total / 10))) setParams(current => { const next = new URLSearchParams(current); next.set('page', '1'); return next })
      }
    }
    void load().catch(cause => {
      if (controller.signal.aborted) return
      const failure = toHttpError(cause); setError(failure.message)
      if (failure.statusCode === 401) authError(failure)
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [tab, roleFilter, staffGroup, activity, duty, q, page, from, to, month, payrollStaffId, version, roleLoading, role, authError, setParams])

  const changed = () => { setProfileModal(undefined); setShiftModal(undefined); setAdjustment(undefined); setPayout(undefined); refresh(value => value + 1) }
  const run = async (work: () => Promise<unknown>) => {
    if (lock.current) return
    lock.current = true; setBusy(true); setError(undefined)
    try { await work(); refresh(value => value + 1) }
    catch (cause) { const failure = toHttpError(cause); setError(failure.message); if (failure.statusCode === 401) authError(failure) }
    finally { lock.current = false; setBusy(false) }
  }
  const closedPeriod = (shift: Shift) => paidPeriodFor(paidPeriods, shift.staffId, shift.date.slice(0, 10))
  const confirmMutation = async (work: () => Promise<void>) => {
    if (lock.current) return
    lock.current = true; setBusy(true); setError(undefined)
    try { await work() }
    catch (cause) { const failure = toHttpError(cause); setError(failure.message); throw failure }
    finally { lock.current = false; setBusy(false) }
  }
  const closedLabel = (period: PaidPeriod) => `Период закрыт ведомостью от ${DateTime.fromISO(period.createdAt, { zone: 'Europe/Moscow' }).toFormat('dd.MM.yyyy')}`
  const reopen = (row: PayrollStatement) => modal.confirm({ title: 'Отменить оплату ведомости?', content: `${row.staff.fullName} · ${dayjs(row.periodStart.slice(0, 10)).format('DD.MM.YYYY')}–${dayjs(row.periodEnd.slice(0, 10)).format('DD.MM.YYYY')}. Связанный расход зарплаты будет отменён в кассе, ведомость станет черновиком, даты смен будут разблокированы. История отмены сохранится.`, okText: 'Отменить оплату', cancelText: 'Назад', autoFocusButton: 'cancel', okButtonProps: { danger: true, 'aria-label': 'Отменить оплату' }, onOk: async () => {
    setReopenError(undefined)
    await confirmMutation(async () => {
      if (!isUuid(row.id)) throw new Error('Некорректный идентификатор ведомости')
      await httpClient.post(`${API_URL}/payroll/calculations/${row.id}/reopen`); changed(); void message.success('Оплата отменена, ведомость переведена в черновик')
    }).catch(failure => {
      if (failure.statusCode === 409) {
        setReopenError(failure.message)
        setStatements([])
        refresh(value => value + 1)
      } else if (failure.statusCode === 401) authError(failure)
    })
  } })
  const complete = (shift: Shift) => run(async () => { if (!isUuid(shift.id)) throw new Error('Некорректный идентификатор смены'); await httpClient.patch(`${API_URL}/staff/shifts/${shift.id}`, { status: 'COMPLETED' }); void message.success('Смена отмечена отработанной') })
  const remove = (shift: Shift) => modal.confirm({ title: 'Удалить смену?', content: `${staff.find(person => person.id === shift.staffId)?.fullName} · ${dayjs(shift.date.slice(0, 10)).format('DD.MM.YYYY')}. Смена будет удалена из табеля.`, okText: 'Удалить смену', cancelText: 'Отмена', okButtonProps: { danger: true }, autoFocusButton: 'cancel', onOk: async () => {
    await confirmMutation(async () => {
      if (!isUuid(shift.id)) throw new Error('Некорректный идентификатор смены')
      await httpClient.delete(`${API_URL}/staff/shifts/${shift.id}`); changed(); void message.success('Смена удалена')
    })
  } })
  const saveCalculation = async (row: Payroll) => {
    if (!isUuid(row.staffId)) throw new Error('Некорректный идентификатор сотрудника')
    const { data } = await httpClient.post<Partial<Payroll>>(`${API_URL}/payroll/calculations`, { staffId: row.staffId, from, to, bonuses: Number(row.bonuses), penalties: Number(row.penalties), expectedUpdatedAt: row.updatedAt ?? null })
    return { ...row, ...data }
  }
  const preparePayout = (row: Payroll) => run(async () => {
    const saved = row.periodClosed ? row : await saveCalculation(row)
    if (!saved.id || !isUuid(saved.id)) throw new Error('Сначала сохраните ведомость')
    if (Number(saved.totalAmount) !== Number(row.totalAmount)) throw new Error('Начисления изменились. Нажмите «Обновить» и проверьте расчет перед выплатой')
    setPayout(saved)
  })
  const shiftActions = (shift: Shift) => {
    const disabled = busy || !!closedPeriod(shift) || financial.isClosed(shift.date)
    return canManage && <Space wrap>
      {shift.status === 'SCHEDULED' && shift.date.slice(0, 10) <= now.toISODate()! && <Button size="small" disabled={disabled} onClick={() => complete(shift)}>Отметить смену отработанной</Button>}
      <Button size="small" disabled={disabled} onClick={() => setShiftModal(shift)}>Изменить смену</Button>
      {isAdministrativeRole(role) && <Button size="small" danger disabled={disabled} onClick={() => remove(shift)}>Удалить смену</Button>}
    </Space>
  }
  const shiftDate = mobileDay ?? (month.slice(0, 7) === now.toFormat('yyyy-MM') ? now.toISODate()! : month)
  const today = now.toISODate()!
  const emptyDescription = tab === 'statements' ? 'Сформированных ведомостей пока нет'
    : q ? 'Нет данных' : tab === 'employees' && canManage ? 'Сотрудников пока нет. Нажмите «+ Добавить сотрудника».'
    : 'Сотрудники не найдены'
  const periodPreset = (offset: number) => {
    const start = now.plus({ months: offset }).startOf('month')
    update({ from: start.toISODate()!, to: start.endOf('month').toISODate()!, page: '1' })
  }
  const dates = Array.from({ length: DateTime.fromISO(month).daysInMonth ?? 31 }, (_, index) => DateTime.fromISO(month).plus({ days: index }))
  const toolbar = <Space wrap className="staff-toolbar">
    {tab === 'employees' && <MobileFilterPanel activeCount={[quickFilter, activity, duty].filter(Boolean).length}><Space wrap>
      <Space wrap role="group" aria-label="Быстрые фильтры персонала">{[
        ['', 'Все'], ['TRAINER', 'Тренеры'], ['administration', 'Владелец и администраторы'], ['stable', 'Персонал конюшни'],
      ].map(([value, label]) => {
        const groupFilter = value === 'stable' || value === 'administration'
        return <Button key={value} aria-pressed={quickFilter === value} type={quickFilter === value ? 'primary' : 'default'} shape="round" onClick={() => update({ role: groupFilter ? '' : value, group: groupFilter ? value : '', page: '1' })}>{label}</Button>
      })}</Space>
      <Select aria-label="Фильтр роли" placeholder="Все роли" allowClear value={roleFilter} style={{ minWidth: 160 }} options={Object.entries(staffRoles).map(([value, label]) => ({ value, label }))} onChange={value => update({ role: value ?? '', group: '', page: '1' })} />
      <Select aria-label="Статус сотрудника" placeholder="Все сотрудники" allowClear value={activity} style={{ minWidth: 170 }} options={[{ value: 'active', label: 'Активные' }, { value: 'archived', label: 'Архив' }]} onChange={value => update({ activity: value ?? '', page: '1' })} />
      <Select aria-label="Статус присутствия" placeholder="Все смены" allowClear value={duty} style={{ minWidth: 160 }} options={[{ value: 'on', label: 'На смене' }, { value: 'off', label: 'Выходной' }]} onChange={value => update({ duty: value ?? '', page: '1' })} />
    </Space></MobileFilterPanel>}
    {trainerView && <Segmented<'cards' | 'table'> aria-label="Вид каталога тренеров" value={trainerLayout} options={[{ label: 'Карточки', value: 'cards' }, { label: 'Таблица', value: 'table' }]} onChange={setTrainerLayout} />}
    {trainerView && <Button onClick={() => update({ tab: 'shifts', page: '1' })}>График работы</Button>}
    {tab === 'shifts' && <><Typography.Text>Месяц</Typography.Text><DatePicker aria-label="Месяц графика" picker="month" locale={ruDatePicker} allowClear={false} value={dayjs(month)} onChange={value => value && update({ month: value.format('YYYY-MM'), page: '1' })} />
      {canManage && <><Button type="primary" disabled={!staff.some(person => person.isActive) || loading || busy} onClick={() => setShiftModal({ date: shiftDate })}>Запланировать смену</Button><Button disabled={!staff.some(person => person.isActive) || loading || busy} onClick={() => setTemplateOpen(true)}>Применить шаблон</Button></>}</>}
    {tab === 'payroll' && <><DatePicker aria-label="Месяц начислений" picker="month" locale={ruDatePicker} allowClear={false} value={dayjs(from).startOf('month')} onChange={value => value && update({ from: value.startOf('month').format('YYYY-MM-DD'), to: value.endOf('month').format('YYYY-MM-DD'), page: '1' })} />
      <Button onClick={() => periodPreset(0)}>Текущий месяц</Button><Button onClick={() => periodPreset(-1)}>Прошлый месяц</Button>
      {payrollStaffId && <Button onClick={() => update({ staffId: '', page: '1' })}>Все сотрудники</Button>}</>}
    {canManage && tab === 'employees' && <Button type="primary" disabled={busy} onClick={() => setProfileModal('new')}>+ Добавить сотрудника</Button>}
    <Button disabled={loading || busy} onClick={() => refresh(value => value + 1)}>{error ? 'Повторить' : 'Обновить'}</Button>
  </Space>
  if (roleLoading) return <div className="loading-page"><Spin aria-label="Загрузка прав" /></div>
  return <div className="staff-page">
    <Typography.Title level={2}><ClubHeading icon="trainer">{trainerView ? 'Тренеры' : 'Персонал'}</ClubHeading></Typography.Title>
    <Typography.Paragraph type="secondary">График работы, табель и зарплата · время Москвы</Typography.Paragraph>
    <Tabs activeKey={tab} onChange={key => update({ tab: key, page: '1' })} items={[{ key: 'employees', label: 'Сотрудники' }, { key: 'shifts', label: 'График' }, { key: 'payroll', label: 'Зарплата' }]} />
    <Card>
      {trainerView && <LiveSearch value={trainerSearch} onChange={setTrainerSearch} placeholder="Поиск по ФИО"
        style={{ maxWidth: 420, marginBottom: 12 }} loading={loading}
        onSearch={value => {
          setTrainerQuery(value.trim())
          if (page !== 1) update({ page: '1' })
        }}
        suggestions={error ? [] : staff.map(person => ({ id: person.id, text: person.fullName }))}
        onSelectSuggestion={id => {
          setSelectedTrainerId(id)
          setTrainerLayout('cards')
        }} />}
      {(tab !== 'employees' || showTrainerCards || loading || !total) && toolbar}
      {tab === 'payroll' && reopenError && !error && <Alert className="staff-feedback" showIcon type="error" message="Не удалось отменить оплату ведомости" description={reopenError} closable onClose={() => setReopenError(undefined)} />}
      {error && <Alert className="staff-feedback" showIcon type="error" message="Не удалось выполнить операцию" description={<span>{error}</span>} />}
      {tab === 'shifts' && !screens.md && <Space wrap className="staff-toolbar"><Typography.Text>Компактный график</Typography.Text><DatePicker aria-label="День графика" placeholder="Все дни месяца" locale={ruDatePicker} format="DD.MM.YYYY" value={mobileDay ? dayjs(mobileDay) : null} disabledDate={date => date.format('YYYY-MM') !== month.slice(0, 7)} onChange={date => update({ day: date?.format('YYYY-MM-DD') ?? '' })} /></Space>}
      {loading ? <div className="stable-loading"><Spin aria-label="Загрузка персонала" /></div> : !total && tab !== 'payroll' ? <Empty description={emptyDescription} /> : <>
        {tab === 'shifts' && (screens.md ? <div className="staff-grid-scroll"><table className="staff-grid"><caption>График смен за {DateTime.fromISO(month).setLocale('ru').toFormat('LLLL yyyy')}</caption><thead><tr><th scope="col">Сотрудник</th>{dates.map(date => <th scope="col" key={date.day}>{date.day}<small>{date.setLocale('ru').toFormat('ccc')}</small></th>)}</tr></thead>
          <tbody>{staff.map(person => <tr key={person.id}><th scope="row" style={{ borderInlineStart: `4px solid ${person.scheduleColor || 'transparent'}` }}>{person.fullName}{canEditStaff(person) && <Button size="small" icon={<EditOutlined />} aria-label={`Редактировать: ${person.fullName}`} onClick={() => setProfileModal(person)} />}<small>{person.roleTitle}{!person.isActive && ' · Неактивен'}</small></th>{dates.map(date => {
            const shift = shifts.find(row => row.staffId === person.id && row.date.slice(0, 10) === date.toISODate())
            const period = paidPeriodFor(paidPeriods, person.id, date.toISODate()!)
            return <td key={date.day} className={period ? 'staff-day-locked' : undefined}>
              {period && <Tooltip trigger={['hover', 'focus']} title={closedLabel(period)}><span tabIndex={0} aria-label={closedLabel(period)}><LockOutlined /> Закрыто</span></Tooltip>}{shift ? <div>{canManage ? <Button className="staff-shift-button" size="small" title={financial.reason(date.toISODate()!)} disabled={financial.isClosed(date.toISODate()!) || busy || !!period} onClick={() => setShiftModal(shift)}><Tag color={shiftColor(shift)}>{shiftLabel(shift)}<br />{shiftInterval(shift)}</Tag></Button> : <Tag color={shiftColor(shift)}>{shiftLabel(shift)}<br />{shiftInterval(shift)}</Tag>}
              {canManage && shift.status === 'SCHEDULED' && date.toISODate()! <= now.toISODate()! && <Button size="small" title={financial.reason(date.toISODate()!)} disabled={financial.isClosed(date.toISODate()!) || busy || !!period} aria-label={`Отметить смену отработанной: ${person.fullName}, ${date.toFormat('dd.MM')}`} onClick={() => complete(shift)}>Отработана</Button>}</div> : canManage && person.isActive && !period && !financial.isClosed(date.toISODate()!) ? <Button type="text" size="small" icon={<PlusOutlined />} disabled={busy} aria-label={`Запланировать смену: ${person.fullName}, ${date.toFormat('dd.MM')}`} onClick={() => setShiftModal({ date: date.toISODate()!, staffId: person.id })} /> : <span aria-label="Нет смены">—</span>}</td>
          })}</tr>)}</tbody></table></div> : <ResponsiveTable<Shift> rowKey="id" dataSource={mobileDay ? shifts.filter(shift => shift.date.slice(0, 10) === mobileDay) : shifts} pagination={{ pageSize: 10 }} locale={{ emptyText: 'В этом месяце смен нет' }} columns={[
            { title: 'Сотрудник', render: (_, row) => staff.find(person => person.id === row.staffId)?.fullName }, { title: 'Дата', render: (_, row) => <>{dayjs(row.date.slice(0, 10)).format('DD.MM.YYYY')}{closedPeriod(row) && <Typography.Paragraph><LockOutlined /> {closedLabel(closedPeriod(row)!)}</Typography.Paragraph>}</> }, { title: 'Время', render: (_, row) => shiftInterval(row) }, { title: 'Статус', render: (_, row) => <Tag color={shiftColor(row)}>{shiftLabel(row)}</Tag> }, ...(canManage ? [{ key: 'actions', title: 'Действия', render: (_: unknown, row: Shift) => shiftActions(row) }] : []),
          ]} />)}
        {showTrainerCards && <TrainerCatalog selected={staff.find(person => person.id === selectedTrainerId)} setSelected={person => setSelectedTrainerId(person?.id)} key={`${today}:${version}:${page}:${activity}:${duty}`} staff={staff} total={total} day={today} canReadSchedule={modules.canRead('SCHEDULE')} canEditStaff={canEditStaff} onEdit={setProfileModal} onShifts={() => update({ tab: 'shifts', page: '1' })} />}
        {tab === 'employees' && !showTrainerCards && <ConfigurableTable<Staff> toolbar={toolbar} storageKey="horse_crm_staff_columns_v1" defaultHiddenColumns={['vk', 'roleTitle']} rowKey="id" dataSource={staff} pagination={false} columns={[
          { key: 'fullName', width: 180, fixed: 'left' as const, title: 'ФИО', dataIndex: 'fullName' },
          { key: 'role', width: 120, align: 'center', title: 'Роль', render: (_, row) => <Tag>{staffRoles[row.user?.role ?? 'OTHER']}</Tag> },
          { key: 'directions', width: 240, title: 'Направления', render: (_, row) => row.user?.role === 'TRAINER' ? <TableCellText>{trainerServiceSettings.filter(({ key }) => row.user?.trainer?.[key] !== false).map(({ title }) => title).join(', ')}</TableCellText> : '—' },
          { key: 'trainerRate', width: 170, title: 'Ставка тренера', render: (_, row) => trainerRateLabel(row) },
          { key: 'roleTitle', width: 140, title: 'Должность', dataIndex: 'roleTitle' },
          { key: 'phone', width: 140, fixed: 'left' as const, title: 'Телефон', render: (_, row) => row.phone || '—' },
          { key: 'vk', width: 70, align: 'center', title: 'VK', render: (_, row) => row.user?.vkId ? <a href={`https://vk.com/id${row.user.vkId}`} target="_blank" rel="noreferrer"><Tag color="blue">VK</Tag></a> : '—' },
          { key: 'status', width: 120, align: 'center', title: 'Статус', render: (_, row) => <Tag color={!row.isActive ? undefined : row.shifts?.length ? 'green' : 'orange'}>{!row.isActive ? 'В архиве' : row.shifts?.length ? 'На смене' : 'Выходной'}</Tag> },
          { key: 'crmAccess', width: 130, align: 'center', title: 'Доступ в CRM', render: (_, row) => <CrmAccessToggle compact name={row.fullName} checked={row.user?.crmAccess ?? false} self={!!row.user?.email && row.user.email === email} disabled={!canEditStaff(row) || row.user?.role === 'OWNER' || busy || !row.isActive || !row.user?.email || row.user.email.endsWith('@staff.invalid')} onChange={next => run(async () => {
            if (!isUuid(row.id)) throw new Error('Некорректный идентификатор сотрудника')
            await httpClient.patch(`${API_URL}/staff/${row.id}`, { createCrmAccess: next })
            void message.success(next ? 'Доступ в CRM включён' : 'Доступ в CRM отключён')
          })} /> },
          { key: 'actions', width: 180, fixed: 'right' as const, title: 'Действия', render: (_, row) => <Space wrap>
            {canEditStaff(row) && <Button onClick={() => setProfileModal(row)}>Редактировать</Button>}
            {modules.canWrite('STAFF_PAYROLL') && row.isActive && (isAdministrativeRole(role) || !!email && row.user?.email === email) && <Button disabled={busy} onClick={() => run(() => { if (!isUuid(row.id)) throw new Error('Некорректный идентификатор сотрудника'); return httpClient.post(`${API_URL}/shifts/${row.shifts?.length ? 'end' : 'start'}`, { staffId: row.id }).then(() => { void message.success(row.shifts?.length ? 'Смена завершена' : 'Смена начата') }) })}>{row.shifts?.length ? 'Закончить смену' : 'Начать смену'}</Button>}
            {canEditStaff(row) && row.isActive && row.user?.role !== 'OWNER' && (!email || row.user?.email !== email) && <Button danger disabled={busy} onClick={() => modal.confirm({ title: `Архивировать: ${row.fullName}?`, content: 'Доступ в CRM будет отключен. История тренировок и начислений сохранится.', okText: 'Архивировать', cancelText: 'Отмена', autoFocusButton: 'cancel', okButtonProps: { danger: true }, onOk: () => confirmMutation(async () => { if (!isUuid(row.id)) throw new Error('Некорректный идентификатор сотрудника'); await httpClient.post(`${API_URL}/staff/${row.id}/archive`); changed(); void message.success('Сотрудник архивирован') }) })}>Архивировать</Button>}
          </Space> },
        ]} />}
        {tab === 'payroll' && <ConfigurableTable<Payroll> storageKey="horse_crm_staff_payroll_columns_v1" defaultHiddenColumns={['roleTitle', 'shiftsTotal', 'lessonsTotal', 'bonuses', 'penalties']} rowKey="staffId" dataSource={payroll} pagination={false} columns={[
          { key: 'fullName', width: 180, fixed: 'left' as const, title: 'Сотрудник', dataIndex: 'fullName' }, { key: 'roleTitle', width: 130, title: 'Должность', dataIndex: 'roleTitle' }, { key: 'shiftsCount', width: 80, align: 'right', title: 'Смен', dataIndex: 'shiftsCount' }, { key: 'lessonsCount', width: 80, align: 'right', title: 'Занятий', dataIndex: 'lessonsCount' },
          { key: 'shiftsTotal', width: 110, align: 'right', title: 'За смены', render: (_, row) => currency(row.shiftsTotal) }, { key: 'lessonsTotal', width: 110, align: 'right', title: 'За занятия', render: (_, row) => currency(row.lessonsTotal) }, { key: 'bonuses', width: 110, align: 'right', title: 'Премии', render: (_, row) => currency(row.bonuses) }, { key: 'penalties', width: 110, align: 'right', title: 'Удержания', render: (_, row) => currency(row.penalties) }, { key: 'totalAmount', width: 120, align: 'right', title: 'Итого', render: (_, row) => <strong>{currency(row.totalAmount)}</strong> },
          { key: 'status', width: 190, align: 'center', title: 'Статус', render: (_, row) => <Tag color={row.isPaid ? 'green' : row.blocked ? 'orange' : undefined}>{row.isPaid ? 'Выплачено' : row.blocked ? 'Пересекается с выплатой' : row.id ? row.periodClosed ? 'К выплате' : 'Черновик' : row.periodClosed ? 'Ведомость не сохранена' : 'Предварительный расчёт'}</Tag> },
          { key: 'lessonBreakdown', width: 360, title: 'Детали начисления', render: (_, row) => row.isPaid && !row.lessonBreakdown?.length ? 'Сохранённая оплаченная ведомость' : <Collapse ghost size="small" items={[{ key: row.staffId, label: 'Показать расчёт', children: <Space direction="vertical">{row.lessonBreakdown?.map(lesson => <div key={lesson.id}>
            <strong>{DateTime.fromISO(lesson.startTime).setZone('Europe/Moscow').toFormat('dd.MM HH:mm')} · {lesson.serviceName}</strong>
            <div>Номинал по прайсу: {currency(lesson.nominalPrice)}</div>
            <div>Оплачено клиентом: {currency(lesson.clientPaid)}</div>
            <div>Начислено тренеру {lesson.payScheme === 'FIXED' ? '(фикс)' : `${lesson.commissionPercent ?? 30}%`}: {currency(lesson.trainerPayout)}</div>
          </div>)}</Space> }]} /> },
          ...(canManage ? [{ key: 'actions', width: 210, fixed: 'right' as const, title: 'Действия', render: (_: unknown, row: Payroll) => !row.isPaid && !row.blocked && <Space wrap>
            {!row.periodClosed && <><Button disabled={busy} onClick={() => setAdjustment(row)}>Премии / Штрафы</Button>
              <Button disabled={busy || Number(row.totalAmount) < 0} onClick={() => run(async () => { await saveCalculation(row); void message.success('Ведомость сохранена') })}>Сохранить ведомость</Button></>}
            {canPay && (!row.periodClosed || row.id) && <Button type="primary" title={financial.reason(today)} disabled={busy || financial.isClosed(today) || Number(row.totalAmount) <= 0} onClick={() => preparePayout(row)}>Выплатить</Button>}
          </Space> }] : []),
        ]} />}
        {tab === 'payroll' && canViewTrainers && <div style={{ marginTop: 24 }}><TrainerStatements canPay={canPay} canReconcile={canPay && role === 'OWNER'} /></div>}
        {tab === 'payroll' && canManage && <Card size="small" title="История ведомостей" style={{ marginTop: 20 }}>
          <ResponsiveTable<PayrollStatement> rowKey="id" dataSource={statements} pagination={{ pageSize: 10 }} locale={{ emptyText: 'Ведомостей пока нет' }} columns={[
            { title: 'Сотрудник', render: (_, row) => row.staff.fullName },
            { title: 'Период', render: (_, row) => `${dayjs(row.periodStart.slice(0, 10)).format('DD.MM.YYYY')}–${dayjs(row.periodEnd.slice(0, 10)).format('DD.MM.YYYY')}` },
            { title: 'Сумма', render: (_, row) => currency(row.totalAmount) },
            { title: 'Статус', render: (_, row) => <Tag color={row.isPaid ? 'green' : undefined}>{row.isPaid ? 'Выплачено' : 'Черновик'}</Tag> },
            { title: 'Действие', render: (_, row) => <Space><Button onClick={() => update({ staffId: row.staffId, from: row.periodStart.slice(0, 10), to: row.periodEnd.slice(0, 10), page: '1' })}>Открыть расчет</Button>{isAdministrativeRole(role) && row.isPaid && <Button danger disabled={busy || financial.isClosed(row.periodStart)} onClick={() => reopen(row)}>Отменить оплату</Button>}</Space> },
          ]} />
        </Card>}
        {tab !== 'payroll' && <Pagination className="staff-pagination" current={page} pageSize={10} total={total} showSizeChanger={false} showTotal={count => `Сотрудников: ${count}`} onChange={next => update({ page: String(next) })} />}
      </>}
    </Card>
    {templateOpen && <WeekTemplateDrawer staff={staff} date={month.slice(0, 7) === now.toFormat('yyyy-MM') ? now.toISODate()! : month} onClose={() => setTemplateOpen(false)} onSaved={() => { setTemplateOpen(false); changed() }} />}
    {profileModal && <ProfileModal staff={profileModal === 'new' ? undefined : profileModal} onClose={() => setProfileModal(undefined)} onSaved={changed} onTelegramChanged={() => refresh(value => value + 1)} />}
    {shiftModal && <ShiftModal variant="drawer" staff={staff} shift={'id' in shiftModal ? shiftModal : undefined} selectedDate={shiftModal.date.slice(0, 10)} initialStaffId={shiftModal.staffId} onClose={() => setShiftModal(undefined)} onSaved={changed} onDelete={isAdministrativeRole(role) ? remove : undefined} />}
    {adjustment && <AdjustmentModal row={adjustment} from={from} to={to} onClose={() => setAdjustment(undefined)} onSaved={changed} />}
    {canPay && payout && <PayoutModal row={payout} from={from} to={to} onClose={() => setPayout(undefined)} onSaved={changed} />}
  </div>
}

