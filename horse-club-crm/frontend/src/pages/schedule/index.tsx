import { MobileFilterPanel } from '../../components/MobileFilterPanel'
import { ClubIcon } from '../../components/ClubIcon'
import { ScheduleDayPanel, ScheduleWeekStrip } from './ScheduleChrome'
import { entriesForDay, paymentCaption, paymentTone, scheduleWeek, trainerInitials, trainerWindows, windowStart, type ScheduleMode } from './scheduleOverview'
import { isAdministrativeRole } from '../../administrativeRole'
import { useFinancialPeriods } from '../../financialPeriods'
import { clubHoursForDate, clubWeekDays } from './clubHours'
import { ClubClosedNotice } from './ClubClosedNotice'
import { QuickSlotBooking } from './QuickSlotBooking'
import { moveConflict, type ScheduleMove } from './reschedule'
import { bookingFailure } from './triad'
import { isUuid } from '../../uuid'
import { LessonDrawer, type LessonDrawerProps } from './LessonDrawer'
import { ScheduleConflictNotice } from './ScheduleConflictNotice'
import { scheduleConflicts } from './triad'
import { useScheduleConflicts } from './useScheduleConflicts'
import { usePermissions } from '../../modulePermissions'
import { LessonCancellation } from './LessonCancellation'
import { LessonSettlement } from './LessonSettlement'
import { bookingBalance, lessonBalance, lessonPaymentSummary, rubles } from './lessonPaymentSummary'
import './lesson-actions.css'
import './schedule-v2.css'
import { ScheduleEventContent } from './ScheduleEventContent'
import { eventSummary } from './scheduleEventPresentation'
import { parallelLayout } from './parallelLayout'
import { calendarBlocks, lessonCount, type ScheduleDensity } from './calendarBlocks'
import { ScheduleGroupContent } from './ScheduleGroupContent'
import { BookingDateTimeInput } from '../../components/BookingDateTimePicker'
import { EntryOverlay } from '../../components/EntryOverlay'
import { LessonGroupBadge, LessonGroupSummary } from './LessonPayments'
import { LessonTrainerField } from './LessonTrainerField'
import { isLessonTrainerLocked } from './trainerLock'
import { LessonDeferredPayment } from './LessonDeferredPayment'
import { ReplaceHorseAction } from './ReplaceHorseAction'
import { HorseIssues } from './HorseIssues'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DateTime } from 'luxon'
import FullCalendar from '@fullcalendar/react'
import timeGridPlugin from '@fullcalendar/timegrid'
import dayGridPlugin from '@fullcalendar/daygrid'
import interactionPlugin from '@fullcalendar/interaction'
import luxonPlugin from '@fullcalendar/luxon3'
import ruLocale from '@fullcalendar/core/locales/ru'
import { Alert, App, Button, Card, Descriptions, Form, Grid, Input, InputNumber, Modal, Select, Space, Spin, Tag, Typography } from 'antd'
import { PlusOutlined, ReloadOutlined, CheckOutlined, CalendarOutlined, CloseOutlined, LeftOutlined, RightOutlined } from '@ant-design/icons'
import { useOnError } from '@refinedev/core'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { useCatalogPermissions } from '../catalogs/permissions'
import type { Arena, Client, Horse, Service, Trainer } from '../catalogs/types'
import { CLUB_TIME_ZONE, formatTime, toInstant, toLocalInput } from './time'
import { statuses, type BookingValues, type ClubSchedule, type Lesson, type Status } from './types'
import { HorseWorkloadBadge, HorseWorkloadList } from './workload'
import { useHorseWorkloads } from './useHorseWorkloads'
import { TriadBookingModal } from './TriadBookingModal'
import { ResourceSchedule, type ResourceGrouping } from './ResourceSchedule'
import { bookingStatusLabels, clientName as personName, dayBounds, disciplines, scheduleEntries, type ScheduleEntry, type TriadBooking, type TriadValues } from './triad'
import { useTriadAvailability } from './useTriadAvailability'
import { BookingLifecycleActions } from './BookingLifecycleActions'
import { catalog } from '../catalogs/loadCatalog'

export function SchedulePage() {
  const financial = useFinancialPeriods()
  const screens = Grid.useBreakpoint()
  const compactLayout = !screens.md
  const { canManage, role } = useCatalogPermissions('schedule')
  const permissions = usePermissions()
  const { message } = App.useApp()
  const { mutate: onError } = useOnError()
  const errorHandler = useRef(onError)
  useEffect(() => { errorHandler.current = onError }, [onError])
  const [error, setError] = useState<string>()
  const report = useCallback((cause: unknown) => {
    const failure = toHttpError(cause)
    setError(failure.message)
    if (failure.statusCode === 401) errorHandler.current(failure)
  }, [])
  const [moving, setMoving] = useState(false)
  const moveLock = useRef(false)
  const [schedule, setSchedule] = useState<ClubSchedule>()
  const [clients, setClients] = useState<Client[]>([])
  const [horses, setHorses] = useState<Horse[]>([])
  const [trainers, setTrainers] = useState<Trainer[]>([])
  const [services, setServices] = useState<Service[]>([])
  const [arenas, setArenas] = useState<Arena[]>([])
  const [ready, setReady] = useState(false)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const refresh = () => setRevision(value => value + 1)
    window.addEventListener('cash-desk-paid', refresh)
    window.addEventListener('lesson-trainer-changed', refresh)
    window.addEventListener('lesson-deleted', refresh)
    window.addEventListener('horse-assignment-changed', refresh)
    window.addEventListener('horse-status-changed', refresh)
    return () => {
      window.removeEventListener('cash-desk-paid', refresh)
      window.removeEventListener('lesson-trainer-changed', refresh)
      window.removeEventListener('lesson-deleted', refresh)
      window.removeEventListener('horse-assignment-changed', refresh)
      window.removeEventListener('horse-status-changed', refresh)
    }
  }, [])
  const [range, setRange] = useState<{ from: string; to: string }>()
  const [trainerId, setTrainerId] = useState<string>()
  const [horseId, setHorseId] = useState<string>()
  const [arenaId, setArenaId] = useState<string>()
  const [lessons, setLessons] = useState<Lesson[]>([])
  const [triadBookings, setTriadBookings] = useState<TriadBooking[]>([])
  const [triadLoading, setTriadLoading] = useState(false)
  const [triadError, setTriadError] = useState<string>()
  const [grouping, setGrouping] = useState<ResourceGrouping>('calendar')
  const [calendarMode, setCalendarMode] = useState<'day' | 'week'>(() => window.matchMedia('(min-width: 768px)').matches ? 'week' : 'day')
  const [mobileWindowsOpen, setMobileWindowsOpen] = useState(false)
  const [densities, setDensities] = useState<Record<ScheduleMode, ScheduleDensity>>({day:'detailed', trainers:'detailed', week:'compact'})
  const [openGroup, setOpenGroup] = useState<string>()
  const [triadSeed, setTriadSeed] = useState<Partial<TriadValues>>()
  const [editingTriad, setEditingTriad] = useState<TriadBooking>()
  const [triadDetail, setTriadDetail] = useState<TriadBooking>()
  const [triadLifecycleBusy, setTriadLifecycleBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const [lessonSeed, setLessonSeed] = useState<Partial<LessonDrawerProps>>()
  const [bookingOpen, setBookingOpen] = useState(false)
  const [editingLesson, setEditingLesson] = useState<Lesson>()
  const [trainerBusy, setTrainerBusy] = useState(false)
  const calendarRef = useRef<FullCalendar>(null)
  const [workloadDate, setWorkloadDate] = useState(() => toLocalInput(new Date()).slice(0, 10))
  const [workloadRevision, setWorkloadRevision] = useState(0)
  const dayRange = dayBounds(workloadDate)
  const week = scheduleWeek(workloadDate)
  const weekFrom = week[0].toUTC().toISO()!
  const weekTo = week[6].plus({ days: 1 }).toUTC().toISO()!
  const overview = useScheduleConflicts(weekFrom, weekTo, undefined, revision + workloadRevision)
  const triadAvailability = useTriadAvailability(dayRange.from, dayRange.to, revision + workloadRevision, report)
  const entries = useMemo(() => scheduleEntries(lessons, triadBookings), [lessons, triadBookings])
  const parallelCount = useMemo(() => Math.max(1, ...parallelLayout(entries).map(row => row.lanes)), [entries])
  const blocks = useMemo(() => calendarBlocks(entries, calendarMode === 'week'), [entries, calendarMode])
  const blockById = useMemo(() => new Map(blocks.map(block => [block.id,block])), [blocks])
  const dayEntries = entriesForDay(entries, workloadDate)
  const visibleTrainers = trainers.filter(t => !trainerId || t.id === trainerId)
  const [windowClock, setWindowClock] = useState(() => Date.now())
  useEffect(() => {
    const timer = globalThis.setInterval(() => setWindowClock(Date.now()), 30_000)
    return () => globalThis.clearInterval(timer)
  }, [])
  const windows = schedule && !overview.loading && !overview.error ? trainerWindows(schedule, workloadDate, visibleTrainers, overview.entries, windowClock) : []
  const [workloadOpen, setWorkloadOpen] = useState(false)
  const [detail, setDetail] = useState<Lesson>()
  const [completing, setCompleting] = useState<Lesson>()
  const [cancelling, setCancelling] = useState<Lesson>()
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const setPaymentBusy = useCallback((busy: boolean) => { savingRef.current = busy; setSaving(busy) }, [])
  const [form] = Form.useForm<BookingValues>()
  const selectedTrainer = Form.useWatch('trainerId', form) as string | undefined
  const selectedStart = Form.useWatch('startTime', form) as string | undefined
  const duration = Form.useWatch('durationMinutes', form) as number | undefined
  const dayWorkloads = useHorseWorkloads([workloadDate, ...lessons.map(lesson => toLocalInput(new Date(lesson.startTime)).slice(0, 10))], revision + workloadRevision, report)
  const bookingDate = selectedStart?.slice(0, 10) ?? ''
  const bookingWorkloads = useHorseWorkloads(bookingOpen ? [bookingDate] : [], revision + workloadRevision, report, editingLesson?.id)
  const bookingLoads = bookingWorkloads.byDate[bookingDate] ?? []
  const selectedHorse = Form.useWatch('horseId', form) as string | undefined
  const selectedHorseIds = (editingLesson?.bookings ?? []).map(booking => selectedHorse ?? booking.horse?.id).filter((id): id is string => Boolean(id))
  let conflictFrom: string | undefined, conflictTo: string | undefined
  try {
    if (bookingOpen && selectedStart && duration) {
      conflictFrom = toInstant(selectedStart)
      conflictTo = new Date(+new Date(conflictFrom) + duration * 60000).toISOString()
    }
  } catch { /* The date field owns invalid input feedback. */ }
  const conflicts = useScheduleConflicts(conflictFrom, conflictTo, editingLesson?.id)
  const horseBusy = scheduleConflicts(conflicts.entries, selectedTrainer, selectedHorseIds).horses.length > 0
  const workloadBlocked = selectedHorseIds.length > 0 && (bookingWorkloads.loading || Boolean(bookingWorkloads.error) || selectedHorseIds.some(id => {
    const row = bookingLoads.find(item => item.horseId === id)
    return !row || row.status === 'UNAVAILABLE' || row.currentWorkloadMinutes + (duration ?? 0) > row.maxDailyWorkloadMinutes
  }))

  useEffect(() => {
    const controller = new AbortController()
    // Catalog options must not remain editable while refreshed from the server.
    // oxlint-disable-next-line react/set-state-in-effect
    setReady(false)
    Promise.all([
      httpClient.get<ClubSchedule>(`${API_URL}/settings/club-schedule`, { signal: controller.signal }),
      catalog<Client>('clients', controller.signal), catalog<Horse>('horses', controller.signal),
      catalog<Trainer>('trainers', controller.signal), catalog<Service>('services', controller.signal),
      catalog<Arena>('arenas', controller.signal),
    ]).then(([settings, clientRows, horseRows, trainerRows, serviceRows, arenaRows]) => {
      if (controller.signal.aborted) return
      setSchedule(settings.data); setClients(clientRows); setHorses(horseRows); setTrainers(trainerRows.filter(row => row.isActive !== false)); setServices(serviceRows); setArenas(arenaRows); setReady(true)
    }).catch(cause => { if (!controller.signal.aborted) report(cause) })
    return () => controller.abort()
  }, [report, revision])

  useEffect(() => {
    if (!range) return
    const controller = new AbortController()
    // Synchronize the loading indicator with this abortable request.
    // oxlint-disable-next-line react/set-state-in-effect
    setLoading(true)
    httpClient.get<Lesson[]>(`${API_URL}/lessons`, { signal: controller.signal, params: { ...range, trainerId, horseId, arenaId } })
      .then(response => { if (!controller.signal.aborted) setLessons(response.data) })
      .catch(cause => { if (!controller.signal.aborted) { setLessons([]); report(cause) } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [range, trainerId, horseId, arenaId, revision, report])

  useEffect(() => {
    if (!range) return
    const controller = new AbortController()
    void Promise.resolve().then(async () => {
      if (controller.signal.aborted) return
      setTriadLoading(true); setTriadError(undefined)
      try {
        const rows = await catalog<TriadBooking>('bookings', controller.signal, { ...range, trainerId, horseId, arenaId })
        if (!controller.signal.aborted) setTriadBookings(rows)
      } catch (cause) {
        if (controller.signal.aborted) return
        const error = toHttpError(cause)
        setTriadBookings([]); setTriadError(error.message)
        if (error.statusCode === 401) report(cause)
      } finally { if (!controller.signal.aborted) setTriadLoading(false) }
    })
    return () => controller.abort()
  }, [range, trainerId, horseId, arenaId, revision, report])

  useEffect(() => { if (grouping === 'calendar') calendarRef.current?.getApi().updateSize() }, [grouping])

  function openTriad(values: Partial<TriadValues> = {}, booking?: TriadBooking) {
    if (!canManage || !ready) return
    const startTime = values.startTime ?? `${workloadDate}T${(schedule ? clubHoursForDate(schedule, workloadDate).openTime : '09:00')}`
    setEditingTriad(booking); setTriadDetail(undefined)
    setTriadSeed({ trainerId, horseId, arenaId, startTime, endTime: DateTime.fromISO(startTime, { zone: CLUB_TIME_ZONE }).plus({ minutes: 60 }).toFormat("yyyy-MM-dd'T'HH:mm"), ...values })
  }
  async function moveEntry(entry: ScheduleEntry, move: ScheduleMove) {
    if (!canManage || !ready || moveLock.current || !entry.active || entry.completed) return
    if (![entry.id, ...(entry.source === 'booking' || move.trainerId ? [move.trainerId] : []), ...(move.arenaId ? [move.arenaId] : [])].every(isUuid)) { void message.warning('Некорректный идентификатор ресурса'); return }
    if (+new Date(move.startTime) === +new Date(entry.startTime) && move.trainerId === entry.trainerId && move.arenaId === entry.arenaId) return
    moveLock.current = true; setMoving(true)
    const oldLesson = lessons.find(row => row.id === entry.id)
    const oldBooking = triadBookings.find(row => row.id === entry.id)
    let optimistic = false
    try {
      // Validate against the complete interval, independently of visible filters.
      const [lessonRows, bookings] = await Promise.all([
        httpClient.get<Lesson[]>(`${API_URL}/lessons`, { params: { from: move.startTime, to: move.endTime } }),
        catalog<TriadBooking>('bookings', new AbortController().signal, { from: move.startTime, to: move.endTime }),
      ])
      const reason = moveConflict(entry, move, scheduleEntries(lessonRows.data, bookings), trainers)
      if (reason) { void message.warning(reason); return }
      optimistic = true
      const trainer = trainers.find(t => t.id === move.trainerId), arena = arenas.find(a => a.id === move.arenaId)
      if (entry.source === 'booking') {
        setTriadBookings(rows => rows.map(row => row.id === entry.id ? { ...row, ...move, arenaId: move.arenaId ?? row.arenaId, trainer: trainer ?? row.trainer, arena: arena ?? row.arena } : row))
        await httpClient.patch(`${API_URL}/bookings/${entry.id}`, move)
      } else {
        setLessons(rows => rows.map(row => row.id === entry.id ? { ...row, startTime: move.startTime, endTime: move.endTime, trainer: trainer ?? row.trainer, arena: arena ?? row.arena } : row))
        await httpClient.patch(`${API_URL}/lessons/${entry.id}/reschedule`, { startTime: move.startTime, durationMinutes: (+new Date(move.endTime) - +new Date(move.startTime)) / 60000, trainerId: move.trainerId || undefined, arenaId: move.arenaId })
      }
      void message.success('Занятие перенесено')
    } catch (cause) {
      if (optimistic) {
        if (entry.source === 'lesson' && oldLesson) setLessons(rows => rows.map(row => row.id === entry.id ? oldLesson : row))
        if (entry.source === 'booking' && oldBooking) setTriadBookings(rows => rows.map(row => row.id === entry.id ? oldBooking : row))
      }
      void message.warning(bookingFailure(toHttpError(cause)).message)
      if (toHttpError(cause).statusCode === 401) report(cause)
    } finally { moveLock.current = false; setMoving(false); setRevision(r => r + 1) }
  }
  function openEntry(entry: ScheduleEntry) {
    if (entry.source === 'lesson') { setError(undefined); setDetail(lessons.find(l => l.id === entry.id)) }
    else setTriadDetail(triadBookings.find(b => b.id === entry.id))
  }

  function openBooking(values: Partial<TriadValues> = {}, minutes = 60) {
    if (!canManage || !ready || savingRef.current) return
    setLessonSeed({ initialDateTime: values.startTime ?? `${workloadDate}T${(schedule ? clubHoursForDate(schedule, workloadDate).openTime : '09:00')}`,
      initialTrainerId: values.trainerId ?? trainerId, initialArenaId: values.arenaId ?? arenaId,
      initialHorseId: values.horseId ?? horseId, initialDurationMinutes: minutes })
  }
  async function saveReschedule(values: BookingValues) {
    if (!editingLesson || savingRef.current || horseBusy || conflicts.loading) return
    const hasHorses = selectedHorseIds.length > 0
    if (hasHorses && (bookingWorkloads.loading || bookingWorkloads.error || values.startTime.slice(0, 10) !== bookingDate || selectedHorseIds.some(horseId => {
      const load = bookingLoads.find(row => row.horseId === horseId)
      return !load || load.status === 'UNAVAILABLE' || load.currentWorkloadMinutes + values.durationMinutes > load.maxDailyWorkloadMinutes
    }))) {
      setError('Проверьте нагрузку лошадей: сохранение доступно после загрузки данных и в пределах суточного лимита.')
      return
    }
    savingRef.current = true; setSaving(true); setError(undefined)
    try {
      const trainerId = editingLesson.trainer ? values.trainerId : undefined
      if (![editingLesson.id, ...(editingLesson.trainer ? [trainerId ?? ''] : []), ...(values.arenaId ? [values.arenaId] : [])].every(isUuid)) throw new Error('Выберите доступные ресурсы')
      await httpClient.patch<Lesson>(`${API_URL}/lessons/${editingLesson.id}/reschedule`, { startTime: toInstant(values.startTime), durationMinutes: values.durationMinutes, trainerId, arenaId: values.arenaId, horseId: values.horseId === editingLesson.bookings[0]?.horse?.id ? undefined : values.horseId })
      setWorkloadDate(values.startTime.slice(0, 10))
      setBookingOpen(false); setRevision(value => value + 1); void message.success(editingLesson ? 'Занятие перенесено' : 'Занятие создано')
    } catch (cause) { report(cause) }
    finally { savingRef.current = false; setSaving(false) }
  }
  function openReschedule(lesson: Lesson) {
    if (!canManage || !ready || savingRef.current || lesson.status !== 'SCHEDULED') return
    setDetail(undefined)
    setEditingLesson(lesson)
    form.resetFields()
    form.setFieldsValue({ horseId: lesson.bookings.length === 1 ? lesson.bookings[0].horse?.id : undefined, serviceId: lesson.service.id, trainerId: lesson.trainer?.id, arenaId: lesson.arena?.id,
      startTime: toLocalInput(new Date(lesson.startTime)), durationMinutes: Math.round((new Date(lesson.endTime).getTime() - new Date(lesson.startTime).getTime()) / 60000),
      participants: lesson.bookings.map(booking => ({ clientId: booking.client.id, horseId: booking.horse?.id, membershipId: booking.membership?.id })) })
    setError(undefined)
    setBookingOpen(true)
  }
  async function changeStatus(status: Exclude<Status, 'SCHEDULED'>) {
    if (!detail || savingRef.current) return
    savingRef.current = true; setSaving(true); setError(undefined)
    try {
      if (!isUuid(detail.id)) throw new Error('Некорректный идентификатор занятия. Обновите расписание')
      const response = await httpClient.patch<Lesson>(`${API_URL}/lessons/${detail.id}/status`, { status })
      setDetail(response.data); setLessons(rows => rows.map(row => row.id === response.data.id ? response.data : row))
      setRevision(value => value + 1)
      const membershipWasDebited = status === 'COMPLETED' && response.data.bookings.some(booking => booking.membership)
      void message.success(membershipWasDebited ? 'Явка отмечена. Занятие списано из абонемента' : 'Статус обновлён')
    } catch (cause) { report(cause) }
    finally { savingRef.current = false; setSaving(false) }
  }
  const trainerOptions = trainers.map(row => ({ value: row.id, label: row.name }))
  const horseOptions = horses.map(row => ({ value: row.id, label: row.name, disabled: row.isUnavailable }))
  const arenaOptions = arenas.map(row => ({ value: row.id, label: row.name, disabled: row.isUnavailable }))
  const failure = error ? <Alert type="error" showIcon message={error} /> : null
  const selectedHours = schedule ? clubHoursForDate(schedule, workloadDate) : undefined
  const mode: ScheduleMode = grouping === 'trainers' ? 'trainers' : calendarMode
  const dayMode = grouping !== 'calendar' || calendarMode === 'day'
  const showDayPanel = grouping === 'trainers' || grouping === 'calendar' && calendarMode === 'day'
  const density = densities[mode]
  const panelVisible = showDayPanel && mobileWindowsOpen
  const weekTitle = week[0].month === week[6].month
    ? `${week[0].day}–${week[6].setLocale('ru').toFormat('d MMMM yyyy')}`
    : `${week[0].setLocale('ru').toFormat('d MMMM')} – ${week[6].setLocale('ru').toFormat('d MMMM yyyy')}`
  const dayTitle = DateTime.fromISO(workloadDate, { zone: CLUB_TIME_ZONE }).setLocale('ru').toFormat('EEEE, d MMMM')
  const goDate = (date: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return
    setOpenGroup(undefined); setWorkloadDate(date); calendarRef.current?.getApi().gotoDate(date)
  }
  const chooseMode = (next: ScheduleMode) => {
    setOpenGroup(undefined); setGrouping(next === 'trainers' ? 'trainers' : 'calendar')
    if (next !== 'trainers') setCalendarMode(next)
    calendarRef.current?.getApi().changeView(next === 'week' ? 'timeGridWeek' : 'timeGridDay', workloadDate)
  }
  const shift = (direction: number) => goDate(DateTime.fromISO(workloadDate, { zone: CLUB_TIME_ZONE }).plus({ days: direction * (dayMode ? 1 : 7) }).toISODate()!)
  return <Space className={`schedule-page schedule-v2-page schedule-density-${density}`} direction="vertical" size={10} style={{ width: '100%' }}>
    {completing && <LessonSettlement lesson={completing} onClose={() => { setDetail(completing); setCompleting(undefined) }}
      onSaved={updated => { setCompleting(undefined); setDetail(updated); setRevision(v => v + 1) }} />}
    {cancelling && <LessonCancellation lesson={cancelling} onClose={() => { setDetail(cancelling); setCancelling(undefined) }}
      onSaved={() => { setCancelling(undefined); setRevision(v => v + 1) }} />}
    <header className="schedule-page-heading">
      <div>
        <h1 className="schedule-v2-title">Расписание<span className="schedule-title-desktop"> занятий</span></h1>
        <Typography.Text type="secondary">{compactLayout ? dayTitle.charAt(0).toUpperCase() + dayTitle.slice(1) + ' · МСК' : 'Планирование тренировок · Москва, UTC+3'}</Typography.Text>
      </div>
      {canManage && <Button className="schedule-v2-create" type="primary" aria-label="Записать на тренировку" icon={<PlusOutlined aria-hidden="true" />} disabled={!ready} onClick={() => openBooking()}><span>Записать на тренировку</span></Button>}
    </header>
    {failure}
    <HorseIssues revision={revision} />
    <section className="schedule-v2-toolbar" aria-label="Управление расписанием">
      <div className="schedule-v2-toolbar-top">
        <div className="schedule-date-nav">
          <Button className="fc-prev-button" icon={<LeftOutlined />} aria-label={dayMode ? 'Предыдущий день' : 'Предыдущая неделя'} onClick={() => shift(-1)} />
          <Button className="fc-next-button" icon={<RightOutlined />} aria-label={dayMode ? 'Следующий день' : 'Следующая неделя'} onClick={() => shift(1)} />
          <Button className="fc-today-button" onClick={() => goDate(toLocalInput(new Date()).slice(0, 10))}>Сегодня</Button>
          <label className="schedule-date-title"><strong className="fc-toolbar-title">{dayMode ? dayTitle.charAt(0).toUpperCase() + dayTitle.slice(1) : weekTitle}</strong>
            <Input aria-label="Дата нагрузки" type="date" value={workloadDate} onClick={event => { try { event.currentTarget.showPicker?.() } catch { /* Native picker may be unavailable. */ } }} onChange={event => goDate(event.target.value)} />
          </label>
        </div>
        <div className="schedule-mode-switch" role="group" aria-label="Вид расписания">
          {([{ value: 'day', label: 'День' }, { value: 'trainers', label: 'День по тренерам' }, { value: 'week', label: 'Неделя' }] as const).map(item =>
            <button type="button" className={mode === item.value && (grouping === 'trainers' || grouping === 'calendar') ? 'is-selected' : ''} aria-pressed={mode === item.value && (grouping === 'trainers' || grouping === 'calendar')} key={item.value} onClick={() => chooseMode(item.value)}>{item.label}</button>)}
        </div>
      </div>
      <div className="schedule-filter-row">
      <MobileFilterPanel activeCount={[trainerId, horseId, arenaId, grouping === 'horses' || grouping === 'arenas'].filter(Boolean).length}><div className="schedule-toolbar schedule-filters">
      <Select aria-label="Фильтр по тренеру" placeholder="Все тренеры" allowClear showSearch optionFilterProp="label" style={{ width: '100%' }} options={trainerOptions} value={trainerId} onChange={setTrainerId} />
      <Select aria-label="Фильтр по лошади" placeholder="Все лошади" allowClear showSearch optionFilterProp="label" style={{ width: '100%' }} options={horseOptions.map(option => ({ ...option, disabled: false }))} value={horseId} onChange={setHorseId} />
      <Select aria-label="Фильтр по манежу" placeholder="Все манежи" allowClear showSearch optionFilterProp="label" style={{ width: '100%' }} options={arenaOptions.map(option => ({ ...option, disabled: false }))} value={arenaId} onChange={setArenaId} />
      <Select aria-label="Группировка расписания" value={grouping} style={{ width: '100%' }} onChange={setGrouping}
        options={[{ value: 'calendar', label: 'Календарь' }, { value: 'trainers', label: 'По тренерам' }, { value: 'horses', label: 'По лошадям' }, { value: 'arenas', label: 'По локациям' }]} />
      <Button className="schedule-v2-reload" aria-label="Обновить" title="Обновить" icon={<ReloadOutlined />} onClick={() => { setError(undefined); setRevision(value => value + 1) }} />
      <Button className="schedule-v2-workload" icon={<ClubIcon name="activity" />} onClick={() => setWorkloadOpen(true)}>Нагрузка лошадей</Button>
    </div></MobileFilterPanel>
    {grouping !== 'horses' && grouping !== 'arenas' && <div className="schedule-density-switch" role="group" aria-label="Плотность расписания">
      {([{value:'compact',label:'Компактно'},{value:'detailed',label:'Подробно'}] as const).map(item=><button type="button" key={item.value} aria-pressed={density === item.value} onClick={() => setDensities(previous => ({...previous,[mode]:item.value}))}>{item.label}</button>)}
    </div>}
    {showDayPanel && <Button className="schedule-mobile-windows" icon={<PlusOutlined />} aria-expanded={mobileWindowsOpen} onClick={() => setMobileWindowsOpen(value => !value)}>Ближайшие окна{windows.length ? ` (${windows.length})` : ''}</Button>}
    </div></section>
    {dayMode && <ScheduleWeekStrip date={workloadDate} entries={overview.entries} loading={overview.loading || Boolean(overview.error)} onDate={goDate} />}
    {(triadError || triadAvailability.error) && <Alert type="error" showIcon message="Не удалось загрузить бронирования или доступность ресурсов" description={triadError || triadAvailability.error}
      action={<Button icon={<ReloadOutlined />} onClick={() => setRevision(r => r + 1)}>Повторить загрузку</Button>} />}
    {dayWorkloads.error && <Alert type="error" showIcon message="Не удалось загрузить нагрузку лошадей" description={dayWorkloads.error}
      action={<Button icon={<ReloadOutlined />} onClick={() => setWorkloadRevision(value => value + 1)}>Повторить</Button>} />}
    {selectedHours && !selectedHours.isWorkingDay && <ClubClosedNotice canConfigure={isAdministrativeRole(role) || role === 'MANAGER'} />}
    <div className={`schedule-v2-board-layout${panelVisible ? ' has-day-panel' : ''}`}>
    <Card className="schedule-calendar schedule-v2-calendar"><Spin spinning={loading || triadLoading || (!ready && !error)}>
      {(grouping === 'calendar' || grouping === 'trainers') && <div className={`schedule-week-overview${showDayPanel?' schedule-day-overview':''}`}><div>
        <strong>{mode === 'week' ? 'Обзор недели' : mode === 'trainers' ? 'Расписание по тренерам' : 'Рабочий день'} · {lessonCount(mode === 'week' ? entries.length : dayEntries.length)}</strong>
        <small>{loading || triadLoading ? 'Загрузка расписания' : mode === 'week' ? 'Пересечения раскрываются одним нажатием' : mode === 'trainers' ? 'По одному столбцу на тренера' : 'Параллельные занятия — широкие карточки'}</small>
      </div><div className="schedule-board-actions"><div className="schedule-payment-legend"><span className="schedule-tone-paid">● Оплачено</span><span className="schedule-tone-partial">● Предоплата</span><span className="schedule-tone-unpaid">● Не оплачено</span></div>
        {showDayPanel && <Button className="schedule-desktop-windows" icon={<PlusOutlined />} aria-expanded={panelVisible} onClick={() => setMobileWindowsOpen(value => !value)}>Ближайшие окна{windows.length ? ` (${windows.length})` : ''}</Button>}
      </div></div>}
      {grouping !== 'calendar' && schedule && <ResourceSchedule grouping={grouping} date={workloadDate} schedule={schedule} entries={entries}
        windows={windows} density={density} compact={compactLayout} allTrainers={trainers} trainerFilter={trainerId} onTrainerFilter={setTrainerId} trainers={visibleTrainers} horses={horses.filter(h => !horseId || h.id === horseId)} arenas={arenas.filter(a => !arenaId || a.id === arenaId)}
        workloads={triadAvailability.data?.horseWorkloads ?? []} occupancy={triadAvailability.data?.arenaOccupancy} moving={moving} onMove={moveEntry} renderQuick={(values, close) => <QuickSlotBooking initial={{ trainerId, arenaId, ...values }} horses={horses} trainers={trainers} arenas={arenas} report={report}
          onAdvanced={seed => { close(); openTriad(seed) }} onSaved={() => { close(); setRevision(r => r + 1) }} />} canManage={canManage && ready} onBook={openBooking} onOpen={openEntry} />}
      <div hidden={grouping !== 'calendar'} className="schedule-calendar-grid" style={{ '--schedule-week-width': `${56 + 7 * (compactLayout ? 110 : 92)}px`, '--schedule-day-width': `${56 + parallelCount * (compactLayout ? 132 : 220)}px` } as React.CSSProperties}>
      {schedule && <FullCalendar ref={calendarRef} plugins={[timeGridPlugin, dayGridPlugin, interactionPlugin, luxonPlugin]} locale={ruLocale}
        timeZone={CLUB_TIME_ZONE} initialView={calendarMode === 'day' ? 'timeGridDay' : 'timeGridWeek'}
        headerToolbar={false} slotDuration="00:30:00" slotLabelInterval="01:00:00" slotLabelFormat={{hour:"2-digit",minute:"2-digit",hour12:false}} dayHeaderFormat={{ weekday: 'short', day: 'numeric' }}
        dayHeaderContent={arg => arg.view.type === 'timeGridWeek' ? <div className="schedule-week-header-cell"><strong>{arg.text}</strong>{!loading && !triadLoading && <small>{entriesForDay(entries,toLocalInput(arg.date).slice(0,10)).length} зан.</small>}</div> : <span>{arg.text}</span>}
        buttonText={{ today: 'Сегодня', week: 'Неделя', day: 'День' }} firstDay={1} allDaySlot={false} nowIndicator height={density === 'detailed' && !compactLayout ? 520 : 'auto'}
        slotMinTime={schedule.openTime} slotMaxTime={schedule.closeTime} businessHours={clubWeekDays(schedule).filter(day => day.isWorkingDay).map(day => ({ daysOfWeek: [day.dayOfWeek % 7], startTime: day.openTime, endTime: day.closeTime }))}
        selectable={canManage && ready} selectMirror selectOverlap={true} slotEventOverlap={false} eventMinHeight={0} eventDisplay="block"
        datesSet={({ start, end, view }) => {
          setCalendarMode(view.type === 'timeGridWeek' ? 'week' : 'day')
          setRange(previous => previous?.from === start.toISOString() && previous.to === end.toISOString() ? previous : { from: start.toISOString(), to: end.toISOString() })
          setWorkloadDate(toLocalInput(view.calendar.getDate()).slice(0, 10))
        }}
        dateClick={({ date }) => setWorkloadDate(toLocalInput(date).slice(0, 10))}
        select={({ start, end, view }) => {
          const date = toLocalInput(start).slice(0, 10)
          setWorkloadDate(date)
          if (clubHoursForDate(schedule, date).isWorkingDay)
            openBooking({ startTime: toLocalInput(start) }, Math.max(1, Math.round((end.getTime() - start.getTime()) / 60000)))
          view.calendar.unselect()
        }}
        events={blocks.map(block => ({ id: block.id,
          title: block.entries.length === 1 ? eventSummary(block.entries[0]) : lessonCount(block.entries.length), start: block.start, end: block.end,
          backgroundColor: 'transparent', borderColor: 'transparent', textColor: 'var(--crm-ink)' }))}
        eventContent={({ event }) => {
          const block = blockById.get(event.id)
          if (!block) return null
          return block.entries.length === 1 ? <ScheduleEventContent entry={block.entries[0]} week={calendarMode === 'week'} /> :
            <ScheduleGroupContent block={block} open={openGroup === block.id} onOpen={() => setOpenGroup(block.id)}
              onClose={() => setOpenGroup(previous => previous === block.id ? undefined : previous)} onEntry={entry => {
                if (entry.source === 'lesson') setWorkloadDate(toLocalInput(new Date(entry.startTime)).slice(0, 10))
                openEntry(entry)
              }} />
        }}
        eventClick={({ event }) => {
          const block = blockById.get(event.id)
          if (!block) return
          if (block.entries.length > 1) { setOpenGroup(block.id); return }
          const entry = block.entries[0]
          if (entry.source === 'lesson') setWorkloadDate(toLocalInput(new Date(entry.startTime)).slice(0, 10))
          openEntry(entry)
        }} />}
      </div>
    </Spin></Card>
    {panelVisible && <div className={`schedule-day-panel-holder${mobileWindowsOpen ? ' is-mobile-open' : ''}`}><ScheduleDayPanel trainers={visibleTrainers} windows={windows} dayEntries={dayEntries} loading={overview.loading} error={overview.error} canBook={canManage && ready} onBook={window => openBooking({ trainerId: window.trainerId, startTime: windowStart(window) })} /></div>}
    </div>
    {lessonSeed && canManage && <LessonDrawer {...lessonSeed} onClose={() => setLessonSeed(undefined)} onSaved={start => {
      setLessonSeed(undefined); setWorkloadDate(start.slice(0, 10)); calendarRef.current?.getApi().gotoDate(start.slice(0, 10)); setRevision(r => r + 1)
    }} />}
    {triadSeed && <TriadBookingModal initial={triadSeed} booking={editingTriad} clients={clients} horses={horses} trainers={trainers} arenas={arenas} report={report}
      onClose={() => setTriadSeed(undefined)} onSaved={start => { setTriadSeed(undefined); setEditingTriad(undefined); setWorkloadDate(start.slice(0, 10)); calendarRef.current?.getApi().gotoDate(start.slice(0, 10)); setRevision(r => r + 1) }} />}
    <Modal className="schedule-detail-modal" open={Boolean(triadDetail)} title="Карточка бронирования" footer={null} keyboard={!triadLifecycleBusy} maskClosable={!triadLifecycleBusy} closable={!triadLifecycleBusy} onCancel={() => { if (!triadLifecycleBusy) setTriadDetail(undefined) }} destroyOnHidden>
      {triadDetail && <Space direction="vertical" style={{ width: '100%' }}><Tag>{bookingStatusLabels[triadDetail.status]}</Tag><Descriptions column={1} items={[
        { key: 'horse', label: 'Лошадь', children: triadDetail.horse.name }, { key: 'trainer', label: 'Тренер', children: triadDetail.trainer.fullName || triadDetail.trainer.name },
        { key: 'client', label: 'Всадник', children: personName(triadDetail.client) }, { key: 'arena', label: 'Локация', children: triadDetail.arena.name },
        { key: 'time', label: 'Интервал', children: `${formatTime(triadDetail.startTime)} — ${formatTime(triadDetail.endTime)}` }, { key: 'discipline', label: 'Дисциплина', children: disciplines[triadDetail.serviceType] },
      ]} />{triadDetail.status === 'scheduled' && new Date(triadDetail.startTime) > new Date() && <ReplaceHorseAction
        bookingId={triadDetail.id} trainerId={triadDetail.trainerId} horseId={triadDetail.horseId} startTime={triadDetail.startTime} endTime={triadDetail.endTime} horses={horses}
        disabled={financial.isClosed(triadDetail.startTime) || triadLifecycleBusy || !ready} report={report} onBusyChange={setTriadLifecycleBusy}
        onSaved={() => { setTriadDetail(undefined); setRevision(value => value + 1) }} />}
      {canManage && <BookingLifecycleActions disabled={financial.isClosed(triadDetail.startTime) || triadLifecycleBusy} key={triadDetail.id} booking={triadDetail} report={report} onBusyChange={setTriadLifecycleBusy} onSaved={() => { setTriadDetail(undefined); setTriadLifecycleBusy(false); setRevision(r => r + 1) }} />}{canManage && <Button disabled={financial.isClosed(triadDetail.startTime) || triadLifecycleBusy || triadDetail.status !== 'scheduled' || !ready} onClick={() => openTriad({ clientId: triadDetail.clientId, horseId: triadDetail.horseId, trainerId: triadDetail.trainerId,
        arenaId: triadDetail.arenaId, membershipId: triadDetail.membershipId ?? undefined, startTime: toLocalInput(new Date(triadDetail.startTime)), endTime: toLocalInput(new Date(triadDetail.endTime)), serviceType: triadDetail.serviceType, costAmount: Number(triadDetail.costAmount) }, triadDetail)}>Редактировать бронирование</Button>}</Space>}
    </Modal>
    <EntryOverlay variant="drawer" title="Перенос занятия" open={bookingOpen} onCancel={() => { if (!saving) setBookingOpen(false) }} footer={null} forceRender width={720} keyboard={!saving} maskClosable={!saving} closable={!saving}>
      {failure}
      <Form form={form} noValidate layout="vertical" onFinish={saveReschedule} disabled={saving}>
        {editingLesson && <><Typography.Paragraph type="secondary">Можно изменить время, длительность, {editingLesson.trainer ? 'тренера и манеж' : 'манеж'}. Переносимое занятие исключено из текущей нагрузки.</Typography.Paragraph><LessonGroupSummary lesson={editingLesson} /></>}
        <Form.Item name="serviceId" label="Услуга" rules={[{ required: true, message: 'Выберите услугу' }]}><Select disabled={Boolean(editingLesson)} showSearch optionFilterProp="label" options={services.map(row => ({ value: row.id, label: row.title || row.name }))} /></Form.Item>
        <ScheduleConflictNotice entries={conflicts.entries} trainerId={selectedTrainer} horseIds={selectedHorseIds} error={conflicts.error} />
        {editingLesson?.trainer && <Form.Item name="trainerId" label="Тренер" rules={[{ required: true, message: 'Выберите тренера' }]}><Select aria-label="Тренер" disabled={isLessonTrainerLocked(editingLesson)} showSearch optionFilterProp="label" options={trainerOptions} /></Form.Item>}
        {editingLesson?.bookings.length === 1 && <Form.Item name="horseId" label="Лошадь">
          <Select showSearch optionFilterProp="label" options={horseOptions} />
        </Form.Item>}
        <Form.Item name="arenaId" label="Манеж" extra="Необязательно для выездного или теоретического занятия."><Select showSearch optionFilterProp="label" options={arenaOptions} /></Form.Item>
        <Form.Item name="startTime" label="Время начала" rules={[{ required: true }, { validator: (_, value: string) => { try { toInstant(value); return Promise.resolve() } catch (cause) { return Promise.reject(cause) } } }]}><BookingDateTimeInput /></Form.Item>
        <Form.Item name="durationMinutes" label="Длительность, мин" rules={[{ required: true }, { type: 'integer', min: 1 }]}><InputNumber min={1} precision={0} /></Form.Item>
        {bookingWorkloads.error && <Alert type="error" showIcon message="Не удалось проверить нагрузку лошадей" description={bookingWorkloads.error}
          action={<Button icon={<ReloadOutlined />} onClick={() => setWorkloadRevision(value => value + 1)}>Повторить проверку</Button>} />}
        {workloadBlocked && !bookingWorkloads.loading && !bookingWorkloads.error && <Typography.Paragraph type="danger" role="status">Выбранная лошадь недоступна или суточный лимит будет превышен.</Typography.Paragraph>}
        <Button type="primary" htmlType="submit" aria-label="Сохранить перенос" aria-busy={saving}
          loading={saving} disabled={!ready || workloadBlocked || horseBusy || conflicts.loading} style={{ marginTop: 16 }}>Сохранить перенос</Button>
      </Form>
    </EntryOverlay>
    <EntryOverlay variant="drawer" className="schedule-detail-modal schedule-v2-detail" width={compactLayout ? '100%' : 522} title="Карточка занятия" open={Boolean(detail)} keyboard={!saving && !trainerBusy} maskClosable={!saving && !trainerBusy} closable={!saving && !trainerBusy} onCancel={() => { if (!saving && !trainerBusy) setDetail(undefined) }} destroyOnHidden
      footer={detail && canManage ? <div className="lesson-status-footer"><small>Статус занятия</small><div className="lesson-primary-actions">
      {detail.status === 'SCHEDULED' && <>
        <Button aria-label="Провести занятие" className="lesson-complete" icon={<CheckOutlined />} disabled={financial.isClosed(detail.startTime) || saving || trainerBusy}
          onClick={() => { setCompleting(detail); setDetail(undefined) }}>Проведено</Button>
        <Button aria-label="Перенести" className="lesson-move" icon={<CalendarOutlined />} disabled={financial.isClosed(detail.startTime) || saving || trainerBusy || !ready} onClick={() => openReschedule(detail)}>Перенос</Button>
      </>}
      {detail.status !== 'CANCELLED' && <Button danger aria-label="Отменить" icon={<CloseOutlined />} disabled={financial.isClosed(detail.startTime) || saving || trainerBusy}
        onClick={() => { setCancelling(detail); setDetail(undefined) }}>Отмена</Button>}
    </div></div> : null}>
      {failure}
      {detail && <div className="lesson-detail-content schedule-v2-lesson-content">
        <p className="lesson-detail-breadcrumb">Расписание / {DateTime.fromISO(detail.startTime, { zone: CLUB_TIME_ZONE }).setLocale('ru').toFormat('EEEE, d MMMM yyyy')}</p>
        <div className="schedule-detail-summary">
          <Tag className={`crm-tag crm-tag--${statuses[detail.status].badge}`} bordered={false}>{statuses[detail.status].label}</Tag>
          <strong>{DateTime.fromISO(detail.startTime, { zone: CLUB_TIME_ZONE }).toFormat('HH:mm')}–{DateTime.fromISO(detail.endTime, { zone: CLUB_TIME_ZONE }).toFormat('HH:mm')}</strong>
          <Typography.Text type="secondary">{detail.service.title || detail.service.name} · {(+new Date(detail.endTime) - +new Date(detail.startTime)) / 60000} мин</Typography.Text>
          <ClubIcon name="calendar" className="lesson-summary-icon" />
        </div>
        <section className="lesson-info-section">
          <h3>Участники <LessonGroupBadge lesson={detail} /></h3>
          {detail.bookings.length ? detail.bookings.map(booking => <div className="lesson-participant" key={booking.id}>
            <span className="schedule-initials">{trainerInitials(personName(booking.client))}</span>
            <div><strong>{personName(booking.client)}</strong><small>Всадник</small>
              {(isAdministrativeRole(role) || role === 'MANAGER') && booking.client.phone && <a className="lesson-participant-phone" href={`tel:${booking.client.phone}`}>{booking.client.phone}</a>}
              {booking.status === 'no_show' && <Tag>Неявка</Tag>}
              {booking.attended && <Tag color="success">Присутствовал</Tag>}
              {booking.membership && <Tag color="green">{booking.membership.type === 'deposit'
                ? permissions.canRead('CASHBOX') ? `Депозит · ${rubles(booking.membership.remainingUnits)}` : 'Депозит'
                : `Абонемент: ${booking.membership.remainedLessons} / ${booking.membership.totalLessons}`}</Tag>}
            </div>
          </div>) : <div className="lesson-participant">Нет участников</div>}
          {detail.trainerNote && <Typography.Text>{detail.trainerNote}</Typography.Text>}
        </section>
        <section className="lesson-info-section">
          <h3>Тренер и ресурсы</h3>
          <div className="lesson-resource-trainer"><LessonTrainerField card compact lesson={detail} disabled={financial.isClosed(detail.startTime) || saving || trainerBusy} onBusyChange={setTrainerBusy} onSaved={updated => { setDetail(updated); setRevision(v => v + 1) }} /></div>
          <div className="lesson-resource-grid">
            {detail.bookings.map(booking => {
              const date = toLocalInput(new Date(detail.startTime)).slice(0, 10)
              const workload = dayWorkloads.byDate[date]?.find(row => row.horseId === booking.horse?.id)
              return <div key={booking.id} className="lesson-resource-card"><small>{detail.bookings.length > 1 ? `Лошадь · ${personName(booking.client)}` : 'Лошадь'}</small><strong>{booking.horse?.name || 'Без лошади'}</strong>
                <HorseWorkloadBadge date={date} workload={workload} />
                {workload && <div className="lesson-workload-track" aria-hidden="true"><span style={{ width: `${workload.maxDailyWorkloadMinutes > 0 ? Math.min(100, workload.currentWorkloadMinutes / workload.maxDailyWorkloadMinutes * 100) : 0}%` }} /></div>}
                {detail.status === 'SCHEDULED' && new Date(detail.startTime) > new Date() && <ReplaceHorseAction
                  bookingId={booking.id} trainerId={detail.trainer?.id} horseId={booking.horse?.id} startTime={detail.startTime} endTime={detail.endTime} horses={horses}
                  disabled={financial.isClosed(detail.startTime) || saving || trainerBusy || !ready} report={report} onBusyChange={busy => { savingRef.current = busy; setSaving(busy) }}
                  onSaved={() => { setDetail(undefined); setRevision(value => value + 1) }} />}
              </div>
            })}
            <div className="lesson-resource-card"><small>Манеж</small><strong>{detail.arena?.name || 'Без манежа'}</strong></div>
          </div>
        </section>
        {(permissions.canRead('CASHBOX') || canManage) && <section className="lesson-info-section">
          <h3>Оплата <span className={`lesson-payment-caption schedule-tone-${paymentTone(lessonPaymentSummary(detail))}`} title={permissions.canRead('CASHBOX') ? lessonPaymentSummary(detail) : undefined}>{paymentCaption(lessonPaymentSummary(detail))}</span></h3>
          <div className="lesson-payment-panel">
            {permissions.canRead('CASHBOX') && <>
              {detail.bookings.some(booking => !booking.membership && !booking.membershipId) && (() => {
                const { cost, paid, remaining } = lessonBalance(detail)
                return <div className="lesson-payment-metrics"><div><small>Стоимость</small><strong>{rubles(cost)}</strong></div><div><small>Внесено</small><strong>{rubles(paid)}</strong></div><div><small>К доплате</small><strong className={remaining > 0 ? 'schedule-tone-partial' : ''}>{rubles(remaining)}</strong></div></div>
              })()}
              <LessonGroupSummary lesson={detail} />
              {detail.bookings.length > 1 && <details className="lesson-payment-breakdown"><summary>Оплата по участникам</summary>{detail.bookings.map(booking => {
                const nominal = Number(detail.pricePerPerson ?? detail.service.price) * (detail.participantsCount ?? 1)
                const { cost, paid, remaining } = bookingBalance(booking, nominal)
                return <div key={booking.id} className="lesson-money"><strong>{personName(booking.client)}</strong> · Стоимость {rubles(cost)} · Скидка {rubles(Math.max(0, nominal - cost))}{!booking.membership && <> · Оплачено {rubles(paid)} · Остаток {rubles(remaining)}</>}</div>
              })}</details>}
              {detail.bookings.length === 1 && (() => {
                const nominal = Number(detail.pricePerPerson ?? detail.service.price) * (detail.participantsCount ?? 1)
                const { cost } = bookingBalance(detail.bookings[0], nominal)
                return nominal > cost && <small className="schedule-secondary">Скидка {rubles(nominal - cost)}</small>
              })()}
            </>}
            <div className="lesson-payment-action"><small>Разовое занятие / абонемент</small>{canManage && <LessonDeferredPayment disabled={trainerBusy} key={detail.id} lesson={detail} onBusyChange={setPaymentBusy} onSaved={updated => { setDetail(updated); setRevision(v => v + 1) }} />}</div>
          </div>
        </section>}
        {canManage && <div className="lesson-detail-actions">
          {detail.status === 'SCHEDULED' && <details key={`other-${detail.id}`} className="lesson-detail-secondary">
            <summary>Другие действия</summary>
            <Space wrap>
              <Button disabled={financial.isClosed(detail.startTime) || saving || trainerBusy} onClick={() => void changeStatus('NO_SHOW')}>Неявка</Button>
              <Button danger disabled={financial.isClosed(detail.startTime) || saving || trainerBusy} onClick={() => { setCancelling(detail); setDetail(undefined) }}>Убрать из расписания</Button>
            </Space>
          </details>}
          {detail.status === 'SCHEDULED' && <small className="schedule-secondary">Неявка и удаление доступны в дополнительных действиях. Удаление выполняется безопасной отменой.</small>}
          {financial.isClosed(detail.startTime) && <Alert type="warning" message="Финансовый период закрыт" />}
        </div>}
      </div>}
    </EntryOverlay>
    <Modal title={`Нагрузка лошадей · ${workloadDate.split('-').reverse().join('.')}`} open={workloadOpen} onCancel={() => setWorkloadOpen(false)} footer={null} width={600} destroyOnHidden>
      <HorseWorkloadList key={workloadDate} rows={triadAvailability.data?.horseWorkloads ?? dayWorkloads.byDate[workloadDate] ?? []} loading={dayWorkloads.loading || triadAvailability.loading}
        error={triadAvailability.error || dayWorkloads.error} onRefresh={() => setWorkloadRevision(value => value + 1)} />
    </Modal>
  </Space>
}

