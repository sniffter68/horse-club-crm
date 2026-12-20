import { isAdministrativeRole } from '../../administrativeRole'
import { usePaymentMethods } from '../payments/usePaymentMethods'
import type { ReceiptMethod } from '../payments/methods'
import { ClientSelectWithCreate } from '../../components/ClientSelectWithCreate'
import { EntryOverlay } from '../../components/EntryOverlay'
import { usePermissions as useModules } from '../../modulePermissions'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useInvalidate, usePermissions } from '@refinedev/core'
import { useLocation } from 'react-router-dom'
import { Alert, App, Button, Form, Input, InputNumber, Select, Space, Statistic } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { isUuid } from '../../uuid'
import { currency, cashTime } from './shared'
import { LessonTrainerField } from '../schedule/LessonTrainerField'
import { LessonMembershipPayment } from '../schedule/LessonMembershipPayment'
import { canPayLessonWithMembership } from '../schedule/membershipSettlement'
import { useFinancialPeriods } from '../../financialPeriods'
import type { Lesson } from '../schedule/types'


type Choice = { value: string; label: string; price: number; bookingId?: string; membershipId?: string; serviceId?: string; serviceType?: string; lessonId?: string }
type Values = { clientId: string; choice: string; amount: number; lessonCost?: number; cashGiven?: number; method: ReceiptMethod | 'MEMBERSHIP'; notes?: string }
const CashDeskContext = createContext<() => void>(() => {})
export function CashDeskButton() {
  const open = useContext(CashDeskContext)
  const modules = useModules()
  const { data: role } = usePermissions({})
  const { pathname } = useLocation()
  if (/^\/cash-desk\/?$/.test(pathname)) return null
  return modules.canWrite('CASHBOX') && (isAdministrativeRole(role) || role === 'MANAGER') ? <Button type="primary" aria-label="Принять платёж" icon={<PlusOutlined />} onClick={open}>Принять платёж</Button> : null
}
export function CashDeskProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [revision, setRevision] = useState(0)
  return <CashDeskContext.Provider value={() => { setRevision(value => value + 1); setOpen(true) }}>
    {children}
    {open && <CashDeskPaymentModal variant="drawer" key={revision} onClose={() => setOpen(false)} />}
  </CashDeskContext.Provider>
}
export function CashDeskPaymentModal({ onClose, variant = 'modal', initialClientId, initialClientName, initialBookingId, initialMembershipId, initialLesson, oneOffPrice, onPaid, onLessonSaved }: { onClose: () => void; variant?: 'modal' | 'drawer'; initialClientId?: string; initialClientName?: string; initialBookingId?: string; initialMembershipId?: string; initialLesson?: Lesson; oneOffPrice?: number; onPaid?: () => void; onLessonSaved?: (lesson: Lesson) => void }) {
  const [form] = Form.useForm<Values>()
  const { message, modal } = App.useApp()
  const invalidate = useInvalidate()
  const modules = useModules()
  const financial = useFinancialPeriods()
  const { data: role } = usePermissions({})
  const [choices, setChoices] = useState<Choice[]>([])
  const [optionsLoading, setOptionsLoading] = useState(Boolean(initialClientId))
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [locked, setLocked] = useState(false)
  const [lesson, setLesson] = useState<Lesson | undefined>(initialLesson)
  const [trainerBusy, setTrainerBusy] = useState(false)
  const [membershipBusy, setMembershipBusy] = useState(false)
  const [cashGivenEdited, setCashGivenEdited] = useState(false)
  const pending = useRef(false)
  const requestId = useRef(crypto.randomUUID())
  const submitted = useRef<Values | null>(null)
  const clientId = Form.useWatch('clientId', form)
  const methods = usePaymentMethods()
  const defaultMethod = methods.options[0]?.value
  useEffect(() => { if (defaultMethod && !form.getFieldValue('method')) form.setFieldsValue({ method: defaultMethod }) }, [defaultMethod, form])
  const method = Form.useWatch('method', form)
  const amount = Form.useWatch('amount', form) ?? 0
  const cashGiven = Form.useWatch('cashGiven', form) ?? 0
  const choice = Form.useWatch('choice', form)
  // Assume exact cash until the cashier explicitly changes the received amount.
  useEffect(() => {
    if (!cashGivenEdited && method === 'CASH') form.setFieldValue('cashGiven', amount)
  }, [amount, cashGivenEdited, form, method])
  const selectedChoice = choices.find(row => row.value === choice)
  const linkedLessonId = selectedChoice?.lessonId
  const lessonId = linkedLessonId ?? (selectedChoice?.bookingId && selectedChoice.bookingId === initialBookingId ? initialLesson?.id : undefined)
  const membershipMode = method === 'MEMBERSHIP'
  const membershipLesson = lesson && lesson.id === lessonId && lesson.bookings[0]?.id === selectedChoice?.bookingId
    && lesson.bookings[0]?.client.id === clientId && canPayLessonWithMembership(lesson)
    && modules.canWrite('SCHEDULE') && (isAdministrativeRole(role) || role === 'MANAGER') && !financial.isClosed(lesson.startTime)
    ? lesson : undefined
  useEffect(() => {
    if (!linkedLessonId || !isUuid(linkedLessonId)) return
    const controller = new AbortController()
    void httpClient.get<Lesson>(`${API_URL}/lessons/${linkedLessonId}`, { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setLesson(data) })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(toHttpError(cause).message) })
    return () => controller.abort()
  }, [linkedLessonId])
  useEffect(() => {
    if (membershipMode && !membershipLesson && !membershipBusy) form.setFieldValue('method', defaultMethod)
  }, [membershipMode, membershipLesson, membershipBusy, defaultMethod, form])
  const change = (Math.round(cashGiven * 100) - Math.round(amount * 100)) / 100
  useEffect(() => {
    if (!clientId || !isUuid(clientId)) return
    const controller = new AbortController()
    Promise.all([
      httpClient.get(`${API_URL}/services`, { params: { _start: 0, _end: 100 }, signal: controller.signal }),
      httpClient.get(`${API_URL}/payments/cash-desk/options/${clientId}`, { signal: controller.signal }),
    ]).then(([services, linked]) => {
      if (controller.signal.aborted) return
      const options: Choice[] = services.data.map((row: { id: string; title: string; name: string; price: string }) => ({ value: `service:${row.id}`, label: row.title || row.name, price: Number(row.price), serviceId: row.id }))
      for (const row of linked.data.bookings) options.unshift({ value: `booking:${row.id}`, label: `Занятие · ${cashTime(row.startTime)} · ${row.lesson?.service?.title || row.lesson?.service?.name || row.serviceType || 'Тренировка'}`, price: Number(row.remainingAmount ?? row.costAmount ?? row.lesson?.service?.price ?? 0), bookingId: row.id, lessonId: row.lesson?.id })
      for (const row of linked.data.memberships) if ((row.type !== 'fixed_lessons' || !row.payments.some((p: { status: string }) => p.status === 'PAID')) && row.status !== 'frozen') options.push({ value: `membership:${row.id}`, label: `Абонемент · ${row.title || row.pricingPlan?.name || row.type}`, price: Number(row.payments.find((p: { status: string }) => p.status === 'PENDING')?.amount || row.pricingPlan?.price || 0), membershipId: row.id })
      options.push({ value: 'manual', label: 'Другая услуга — указать сумму', price: 0, serviceType: 'Другая услуга' })
      if (oneOffPrice != null && initialBookingId && !options.some(row => row.bookingId === initialBookingId)) options.unshift({ value: `booking:${initialBookingId}`, label: 'Разовое занятие', price: oneOffPrice, bookingId: initialBookingId })
      setChoices(options)
      if ((initialBookingId || initialMembershipId) && clientId === initialClientId && !form.isFieldTouched('choice')) {
        const selected = options.find(row => initialBookingId ? row.bookingId === initialBookingId : row.membershipId === initialMembershipId)
        if (selected) {
          form.setFieldValue('choice', selected.value)
          form.setFieldValue('amount', oneOffPrice ?? selected.price)
        }
      }
    }).catch(cause => { if (!controller.signal.aborted) setError(toHttpError(cause).message) })
      .finally(() => { if (!controller.signal.aborted) setOptionsLoading(false) })
    return () => controller.abort()
  }, [clientId, form, initialBookingId, initialMembershipId, initialClientId, oneOffPrice])
  const close = () => {
    if (pending.current || trainerBusy || membershipBusy) return
    if (form.isFieldsTouched()) modal.confirm({ title: 'Закрыть кассу?', content: 'Введённые данные платежа будут потеряны.', okText: 'Закрыть', cancelText: 'Продолжить', onOk: onClose })
    else onClose()
  }
  const pay = async (values: Values) => {
    if (pending.current || trainerBusy || membershipBusy || values.method === 'MEMBERSHIP' || (lessonId && lesson?.id !== lessonId)) return
    const selected = choices.find(row => row.value === values.choice)
    if (!selected) return
    if ([values.clientId, selected.bookingId, selected.membershipId, selected.serviceId].filter((id): id is string => Boolean(id)).some(id => !isUuid(id))) { setError('Выберите корректные записи из справочников'); return }
    if (values.method === 'CASH' && change < 0) return
    // Keep the operation key and payload after an uncertain network outcome.
    const payload = submitted.current ?? values
    const source = choices.find(row => row.value === payload.choice) ?? selected
    submitted.current = payload
    setLocked(true)
    pending.current = true; setBusy(true); setError(undefined)
    try {
      const { data } = await httpClient.post(`${API_URL}/payments/cash-desk`, {
        ...(oneOffPrice != null && source.bookingId === initialBookingId ? { lessonCost: payload.amount } : {}),
        requestId: requestId.current, clientId: payload.clientId, amount: payload.amount,
        method: payload.method,
        ...(payload.method === 'CASH' ? { cashGiven: payload.cashGiven } : {}), notes: payload.notes,
        bookingId: source.bookingId, membershipId: source.membershipId, serviceId: source.serviceId, serviceType: source.serviceType,
      })
      void message.success(data.method === 'CASH' ? `Платёж проведён. Сдача: ${currency(data.cashChange)}` : 'Платёж проведён')
      void invalidate({ invalidates: ['all'] })
      window.dispatchEvent(new Event('cash-desk-paid'))
      onPaid?.()
      onClose()
    } catch (cause) {
      const failure = toHttpError(cause)
      setError(failure.message + (failure.statusCode === 0 || failure.statusCode >= 500 ? ' Повторите проведение: данные операции сохранены, повторный платёж не создастся.' : ''))
      if (failure.statusCode > 0 && failure.statusCode < 500) { submitted.current = null; setLocked(false) }
    } finally { pending.current = false; setBusy(false) }
  }
  return <><EntryOverlay variant={variant} className="cash-desk-modal" forceRender open title="Принять оплату / Касса" onCancel={close} maskClosable={false} width={600}
    footer={<Space><Button disabled={busy || membershipBusy} onClick={close}>Отмена</Button>{!membershipMode && <Button type="primary" loading={busy} disabled={trainerBusy || Boolean(lessonId && lesson?.id !== lessonId) || (!locked && !methods.options.some(option => option.value === method)) || optionsLoading || !isUuid(clientId) || !choices.some(row => row.value === choice) || amount <= 0 || (method === 'CASH' && change < 0)} onClick={() => form.submit()}>Провести платёж</Button>}</Space>}>
    {error && <Alert role="alert" type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
    <Form form={form} layout="vertical" noValidate initialValues={{ clientId: initialClientId }} onFinish={pay} disabled={busy || locked || membershipBusy} scrollToFirstError>
      <h3 className="booking-section-title">Клиент и назначение</h3>
      <Form.Item name="clientId" label="Клиент" rules={[{ required: true, message: 'Выберите клиента' }]}>
        <ClientSelectWithCreate selectedClientName={clientId === initialClientId ? initialClientName : undefined} disabled={oneOffPrice != null || membershipBusy} onChange={value => {
          const selected = choices.find(row => row.value === form.getFieldValue('choice'))
          if (selected?.bookingId || selected?.membershipId) form.setFieldValue('choice', undefined)
          setChoices([]); setOptionsLoading(Boolean(value))
        }} />
      </Form.Item>
      <Form.Item name="choice" label="Услуга / занятие / абонемент" rules={[{ required: true, message: 'Выберите услугу' }]}>
        <Select aria-label="Услуга / занятие / абонемент" showSearch optionFilterProp="label" loading={optionsLoading} disabled={oneOffPrice != null || !clientId || optionsLoading || busy || locked || membershipBusy} options={choices} placeholder="Выберите основание платежа" onChange={value => { form.setFieldValue('amount', choices.find(row => row.value === value)?.price); if (membershipMode) form.setFieldValue('method', defaultMethod) }} />
      </Form.Item>
      {lessonId && lesson?.id === lessonId && <LessonTrainerField lesson={lesson} disabled={busy || locked || membershipBusy} onSaved={updated => { setLesson(updated); onLessonSaved?.(updated) }} onBusyChange={setTrainerBusy} />}
      <h3 className="booking-section-title">Полученная оплата</h3>
      {!membershipMode && <Form.Item name="amount" label="Сумма чека, ₽" rules={[{ required: true, type: 'number', min: 0.01, message: 'Введите сумму больше нуля' }]}><InputNumber aria-label="Сумма чека, ₽" min={0.01} max={9999999999.99} precision={2} style={{ width: '100%' }} /></Form.Item>}
      {methods.error && <Alert showIcon type="error" message={methods.error} action={<Button onClick={methods.retry}>Повторить</Button>} />}
      <Form.Item name="method" label="Способ оплаты" rules={[{ required: true }]}><Select aria-label="Способ оплаты" virtual={false} loading={methods.loading} disabled={busy || locked || membershipBusy || trainerBusy} options={[...methods.options, ...(membershipLesson ? [{ value: 'MEMBERSHIP', label: 'Абонемент' }] : [])]} /></Form.Item>
      {membershipMode && membershipLesson && <LessonMembershipPayment key={membershipLesson.id} lesson={membershipLesson} disabled={trainerBusy || busy || locked} onBusyChange={setMembershipBusy} onSaved={updated => {
        void invalidate({ invalidates: ['all'] }); onLessonSaved?.(updated); onPaid?.(); onClose()
      }} />}
      {method === 'CASH' && <>
        <Form.Item name="cashGiven" label="Внесено клиентом, ₽" rules={[{ required: true, type: 'number', min: amount, message: 'Внесено меньше суммы чека' }]}><InputNumber aria-label="Внесено клиентом, ₽" min={0} max={9999999999.99} precision={2} style={{ width: '100%' }} onChange={() => setCashGivenEdited(true)} /></Form.Item>
        <Space wrap style={{ marginBottom: 16 }}>{[1000, 2000, 5000].map(value => <Button key={value} onClick={() => { setCashGivenEdited(true); form.setFieldValue('cashGiven', cashGiven + value) }}>+{value}</Button>)}<Button onClick={() => { setCashGivenEdited(true); form.setFieldValue('cashGiven', amount) }}>Без сдачи</Button></Space>
        <div className="cash-desk-change" aria-live="polite"><Statistic title={change < 0 ? 'Не хватает' : 'Сдача'} value={Math.abs(change)} precision={2} suffix="₽" />{change < 0 && <span>Увеличьте внесённую сумму</span>}</div>
      </>}
      {!membershipMode && <Form.Item name="notes" label="Комментарий"><Input.TextArea rows={2} maxLength={500} style={{ resize: 'none' }} /></Form.Item>}
    </Form>
  </EntryOverlay>
  </>
}
