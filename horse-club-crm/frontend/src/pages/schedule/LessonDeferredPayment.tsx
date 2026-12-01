import { isMembershipActive } from '../memberships/activity'
import { useEffect, useRef, useState } from 'react'
import { Alert, App, Button, Select, Space, Typography } from 'antd'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { usePermissions } from '../../modulePermissions'
import { isUuid } from '../../uuid'
import { CashDeskPaymentModal } from '../cash-desk/CashDeskPaymentModal'
import { MembershipCreate } from '../memberships/create'
import type { ClientWithMemberships, Lesson, MembershipSummary } from './types'
import { lessonBalance } from './lessonPaymentSummary'
import { useFinancialPeriods } from '../../financialPeriods'

export function LessonDeferredPayment({ lesson, onSaved, onBusyChange, disabled = false }: { lesson: Lesson; disabled?: boolean; onSaved: (lesson: Lesson) => void; onBusyChange: (busy: boolean) => void }) {
  const financial = useFinancialPeriods()
  const frozen = financial.isClosed(lesson.startTime)
  const access = usePermissions()
  const { message } = App.useApp()
  const [cashOpen, setCashOpen] = useState(false)
  const [saleOpen, setSaleOpen] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const [memberships, setMemberships] = useState<MembershipSummary[]>([])
  const [selected, setSelected] = useState<string>()
  const [selectionTime, setSelectionTime] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const [error, setError] = useState<string>()
  useEffect(() => { onBusyChange(busy || cashOpen || saleOpen) }, [busy, cashOpen, saleOpen, onBusyChange])
  useEffect(() => () => onBusyChange(false), [onBusyChange])
  const booking = lesson.bookings[0]
  const eligible = lesson.paymentStatus === 'UNPAID' && lesson.bookings.length === 1 && lesson.service.allowMembership && lesson.pricePerPerson == null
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
    if (pending.current || disabled) return
    pending.current = true; setBusy(true); setError(undefined); setChoosing(true)
    try {
      if (!isUuid(booking.client.id)) throw new Error('Некорректный идентификатор клиента')
      const { data } = await httpClient.get<ClientWithMemberships>(`${API_URL}/clients/${booking.client.id}`)
      const now = Date.now()
      setSelectionTime(now)
      const start = +new Date(lesson.startTime)
      const rows = data.memberships.filter(m => isMembershipActive(m, now)
        && m.type === 'fixed_lessons' && m.remainedLessons > 0 && (!m.serviceId || m.serviceId === lesson.service.id)
        && (!m.validFrom || +new Date(m.validFrom) <= now) && +new Date(m.validUntil) >= now
        && (start <= now || ((!m.validFrom || +new Date(m.validFrom) <= start) && +new Date(m.validUntil) >= +new Date(lesson.endTime))))
      setMemberships(rows)
      setSelected(rows.length === 1 ? rows[0].id : undefined)
    } catch (cause) { setError(toHttpError(cause).message) }
    finally { pending.current = false; setBusy(false) }
  }
  async function attach(membershipId: string, sold = false) {
    if (pending.current || disabled) return
    pending.current = true; setBusy(true); setError(undefined); setSelected(membershipId)
    try {
      if (!isUuid(lesson.id) || !isUuid(membershipId)) throw new Error('Выберите корректный абонемент')
      const { data } = await httpClient.post<Lesson>(`${API_URL}/lessons/${lesson.id}/pay-with-membership`, { membershipId })
      window.dispatchEvent(new Event('cash-desk-paid'))
      void message.success('Занятие оплачено абонементом')
      onSaved(data)
    } catch (cause) { setError(`${sold ? 'Абонемент продан. Привязка не завершена; повторите списание выбранного абонемента. ' : ''}${toHttpError(cause).message}`) }
    finally { pending.current = false; setBusy(false) }
  }
  return <Space direction="vertical" style={{ width: '100%' }}>
    <Alert type="warning" showIcon message="Занятие не оплачено" description="Примите оплату или спишите занятие с абонемента." />
    {error && <Alert role="alert" type="error" showIcon message={error} />}
    <Select aria-label="Режим оплаты занятия" style={{ width: '100%' }} value={cashOpen ? 'ONE_OFF' : choosing ? 'MEMBERSHIP' : 'FUTURE'} disabled={busy || disabled}
      options={[
        { value: 'FUTURE', label: 'В счет будущего абонемента / оплатить позже' },
        { value: 'ONE_OFF', label: 'Разовое занятие', disabled: !access.canWrite('CASHBOX') },
        { value: 'MEMBERSHIP', label: 'Списание с активного абонемента', disabled: !eligible },
      ]} onChange={value => {
        if (value === 'ONE_OFF') { setChoosing(false); setCashOpen(true) }
        else if (value === 'MEMBERSHIP') void chooseMembership()
        else setChoosing(false)
      }} />
    <Space wrap>
      {access.canWrite('CASHBOX') && <Button disabled={busy || disabled} onClick={() => setCashOpen(true)}>Принять оплату в кассу</Button>}
      {eligible && <Button title={financial.reason(lesson.startTime)} loading={busy} disabled={disabled || frozen} onClick={() => void chooseMembership()}>Списать с абонемента</Button>}
      {eligible && canSell && <Button title={financial.reason(lesson.startTime)} disabled={busy || disabled || frozen} onClick={() => setSaleOpen(true)}>Продать абонемент и привязать</Button>}
    </Space>
    {choosing && <Space direction="vertical" style={{ width: '100%' }}>
      {!busy && !memberships.length && !error && <Typography.Text type="secondary">У клиента нет активных абонементов с доступными занятиями.</Typography.Text>}
      <Select aria-label="Абонемент для оплаты" style={{ width: '100%' }} loading={busy} disabled={busy || disabled} value={selected} placeholder="Выберите абонемент"
        options={memberships.map(m => ({ value: m.id, label: `${m.title || m.pricingPlan?.name || 'Абонемент'}${m.isShared ? ` · Семейный: ${m.ownerName || 'Общий доступ'}` : ''} · Осталось: ${m.remainedLessons}` }))} onChange={setSelected} />
      {lateMembership && <Alert type="info" showIcon message="Отложенная оплата: абонемент оформлен после даты занятия" />}
      <Button type="primary" loading={busy} disabled={!selected || disabled} onClick={() => { if (selected) void attach(selected) }}>Списать занятие</Button>
    </Space>}
    {cashOpen && <CashDeskPaymentModal oneOffPrice={oneOffPrice} initialClientId={booking.client.id} initialClientName={booking.client.name} initialBookingId={booking.id} onClose={() => setCashOpen(false)} onLessonSaved={onSaved} onPaid={() => void refresh()} />}
    {saleOpen && <MembershipCreate initialClientId={booking.client.id} initialServiceId={lesson.service.id} onClose={() => setSaleOpen(false)} onSold={membership => {
      setSaleOpen(false); setChoosing(true)
      setMemberships([membership])
      void attach(membership.id, true)
    }} />}
  </Space>
}
