import { useEffect, useRef, useState } from 'react'
import { Alert, App, Button, Select, Space, Typography } from 'antd'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { usePermissions } from '../../modulePermissions'
import { isUuid } from '../../uuid'
import { CashDeskPaymentModal } from '../cash-desk/CashDeskPaymentModal'
import { MembershipCreate } from '../memberships/create'
import type { Lesson, MembershipSummary } from './types'
import { canConvertLessonToMembership, canPayLessonWithMembership, loadLessonMemberships, payLessonWithMembership } from './membershipSettlement'
import { useCatalogPermissions } from '../catalogs/permissions'
import { lessonBalance } from './lessonPaymentSummary'
import { useFinancialPeriods } from '../../financialPeriods'

export function LessonDeferredPayment({ lesson, onSaved, onBusyChange, disabled = false }: { lesson: Lesson; disabled?: boolean; onSaved: (lesson: Lesson) => void; onBusyChange: (busy: boolean) => void }) {
  const financial = useFinancialPeriods()
  const frozen = financial.isClosed(lesson.startTime)
  const access = usePermissions()
  const { canManage } = useCatalogPermissions('services')
  const { message } = App.useApp()
  const [cashOpen, setCashOpen] = useState(false)
  const [saleOpen, setSaleOpen] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const [open, setOpen] = useState(false)
  const [memberships, setMemberships] = useState<MembershipSummary[]>([])
  const [selected, setSelected] = useState<string>()
  const [selectionTime, setSelectionTime] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const [error, setError] = useState<string>()
  useEffect(() => { onBusyChange(busy || cashOpen || saleOpen) }, [busy, cashOpen, saleOpen, onBusyChange])
  useEffect(() => () => onBusyChange(false), [onBusyChange])
  const booking = lesson.bookings[0]
  const eligible = canPayLessonWithMembership(lesson)
  const convertible = canManage && canConvertLessonToMembership(lesson)
  const canRevisePrice = !frozen && lesson.bookings.length === 1 && !booking?.membership && lesson.paymentStatus === 'UNPAID' && Number(lesson.prepaymentAmount ?? 0) === 0 && Number(lesson.finalPaymentAmount ?? 0) === 0 && !booking?.payments?.some(payment => payment.status === 'PAID')
  const oneOffPrice = canRevisePrice ? Number(lesson.cost) > 0 ? Number(lesson.cost) : Number(lesson.service.price ?? 0) : undefined
  const canSell = !access.isEnabled('CASHBOX') || access.canWrite('CASHBOX')
  const selectedMembership = memberships.find(membership => membership.id === selected)
  const lateMembership = +new Date(lesson.startTime) <= selectionTime && selectedMembership?.validFrom
    && +new Date(selectedMembership.validFrom) > +new Date(lesson.startTime)
  if (!access.canWrite('SCHEDULE') || lesson.status === 'CANCELLED' || !booking || (lessonBalance(lesson).remaining <= 0 && lesson.paymentStatus !== 'UNPAID') || lesson.paymentStatus === 'PAID_BY_MEMBERSHIP') return null

  async function refresh() {
    try {
      if (!isUuid(lesson.id)) throw new Error('Некорректный идентификатор занятия')
      const { data } = await httpClient.get<Lesson>(`${API_URL}/lessons/${lesson.id}`)
      onSaved(data)
    } catch (cause) { setError(toHttpError(cause).message) }
  }
  async function chooseMembership() {
    if (pending.current || disabled || frozen || !eligible) return
    pending.current = true; setBusy(true); setError(undefined); setChoosing(true)
    try {
      const { memberships: rows, now } = await loadLessonMemberships(lesson)
      setSelectionTime(now)
      setMemberships(rows)
      setSelected(rows.length === 1 ? rows[0].id : undefined)
    } catch (cause) { setError(toHttpError(cause).message) }
    finally { pending.current = false; setBusy(false) }
  }
  async function createMembership() {
    if (pending.current || disabled || frozen || !convertible || !canSell) return
    pending.current = true; setBusy(true); setError(undefined)
    try {
      if (!isUuid(lesson.service.id) || !isUuid(lesson.id)) throw new Error('Некорректная услуга занятия')
      if (!lesson.service.allowMembership) {
        await httpClient.patch(`${API_URL}/services/${lesson.service.id}`, { allowMembership: true })
        const { data } = await httpClient.get<Lesson>(`${API_URL}/lessons/${lesson.id}`)
        onSaved(data)
      }
      setSaleOpen(true)
    } catch (cause) { setError(toHttpError(cause).message) }
    finally { pending.current = false; setBusy(false) }
  }
  async function attach(membershipId: string) {
    if (pending.current || disabled || frozen || !eligible) return
    pending.current = true; setBusy(true); setError(undefined); setSelected(membershipId)
    try {
      const data = await payLessonWithMembership(lesson.id, membershipId)
      void message.success('Занятие оплачено абонементом')
      onSaved(data)
    } catch (cause) { setError(toHttpError(cause).message) }
    finally { pending.current = false; setBusy(false) }
  }
  return <Space className="lesson-deferred-payment" data-open={open} direction="vertical" style={{ width: '100%' }}>
    <Button type="primary" disabled={disabled || busy} onClick={() => setOpen(value => !value)} aria-expanded={open}>Оплата</Button>
    {open && <>
    {error && <Alert role="alert" type="error" showIcon message={error} />}
    <Select aria-label="Оплата занятия" placeholder="Разовое занятие или абонемент" style={{ width: '100%' }} value={choosing ? 'MEMBERSHIP' : undefined} disabled={busy || disabled}
      options={[
        ...(access.canWrite('CASHBOX') ? [{ value: 'ONE_OFF', label: 'Разовое занятие' }] : []),
        ...(eligible ? [{ value: 'MEMBERSHIP', label: 'Списать с абонемента', disabled: frozen }] : []),
        ...(convertible && canSell ? [{ value: 'SALE', label: 'Занятие по абонементу', disabled: frozen }] : []),
      ]} onChange={value => {
        if (value === 'ONE_OFF') { setChoosing(false); setCashOpen(true) }
        else if (value === 'MEMBERSHIP') void chooseMembership()
        else if (value === 'SALE') void createMembership()
      }} />
    {choosing && <Space direction="vertical" style={{ width: '100%' }}>
      {!busy && !memberships.length && !error && <Typography.Text type="secondary">У клиента нет активных абонементов с доступными занятиями.</Typography.Text>}
      <Select aria-label="Абонемент для оплаты" style={{ width: '100%' }} loading={busy} disabled={busy || disabled} value={selected} placeholder="Выберите абонемент"
        options={memberships.map(m => ({ value: m.id, label: `${m.title || m.pricingPlan?.name || 'Абонемент'}${m.isShared ? ` · Семейный: ${m.ownerName || 'Общий доступ'}` : ''} · Осталось: ${m.remainedLessons}` }))} onChange={setSelected} />
      {lateMembership && <Alert type="info" showIcon message="Отложенная оплата: абонемент оформлен после даты занятия" />}
      <Button type="primary" loading={busy} disabled={!selected || disabled} onClick={() => { if (selected) void attach(selected) }}>Списать занятие</Button>
    </Space>}
    </>}
    {cashOpen && <CashDeskPaymentModal oneOffPrice={oneOffPrice} initialLesson={lesson} initialClientId={booking.client.id} initialClientName={booking.client.name} initialBookingId={booking.id} onClose={() => setCashOpen(false)} onLessonSaved={onSaved} onPaid={() => void refresh()} />}
    {saleOpen && <MembershipCreate initialClientId={booking.client.id} initialServiceId={lesson.service.id} onClose={() => setSaleOpen(false)} onSold={membership => {
      setSaleOpen(false); setChoosing(true)
      setSelected(membership.id)
      setSelectionTime(Date.now())
      setMemberships(previous => [membership, ...previous.filter(row => row.id !== membership.id)])
      void loadLessonMemberships(lesson).then(({ memberships: rows }) => {
        setMemberships([membership, ...rows.filter(row => row.id !== membership.id)])
      }).catch(() => undefined)
    }} />}
  </Space>
}
