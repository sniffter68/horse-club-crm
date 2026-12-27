import { useEffect, useRef, useState } from 'react'
import { Alert, App, Button, Checkbox, InputNumber, Modal, Select, Typography } from 'antd'
import { useInvalidate } from '@refinedev/core'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { usePermissions } from '../../modulePermissions'
import { isUuid } from '../../uuid'
import { personName } from '../cards/format'
import { isMembershipActive } from '../memberships/activity'
import { usePaymentMethods } from '../payments/usePaymentMethods'
import { bookingBalance, lessonBalance, rubles } from './lessonPaymentSummary'
import { paymentMethods } from '../payments/methods'
import { LessonMembershipReplacement } from './LessonPayments'
import type { ClientWithMemberships, Lesson, MembershipSummary } from './types'

type Receipt = { method?: string; amount: number }
type Choice = { attended: boolean; membershipId?: string; receipts: Receipt[] }
type Booking = Lesson['bookings'][number]
const cents = (value: number) => Math.round(value * 100)

export function LessonSettlement({ lesson, onClose, onSaved }: {
  lesson: Lesson; onClose: () => void; onSaved: (updated: Lesson) => void
}) {
  const permissions = usePermissions()
  const methods = usePaymentMethods()
  const { message } = App.useApp()
  const invalidate = useInvalidate()
  const lock = useRef(false)
  const requestId = useRef(crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [memberships, setMemberships] = useState<Record<string, MembershipSummary[]>>({})
  const [payer, setPayer] = useState<string>()
  const nominal = Number(lesson.pricePerPerson ?? lesson.service.price) * (lesson.participantsCount ?? 1)
  const canPay = permissions.canWrite('CASHBOX')
  const single = lesson.bookings.length === 1 ? lessonBalance(lesson) : undefined
  const summary = (b: Booking) => single && !b.membership ? single : bookingBalance(b, nominal)
  const [choices, setChoices] = useState<Record<string, Choice>>(() => Object.fromEntries(lesson.bookings.map(b => {
    const { remaining } = summary(b)
    return [b.id, { attended: lesson.bookings.length === 1 || Boolean(b.attended), membershipId: b.membership?.id,
      receipts: remaining && !b.membership && canPay ? [{ amount: remaining }] : [] }]
  })))
  useEffect(() => {
    if (!permissions.canRead('SCHEDULE') || !lesson.service.allowMembership || lesson.pricePerPerson != null) return
    const controller = new AbortController()
    for (const booking of lesson.bookings) {
      if (booking.membership || !isUuid(booking.client.id) || !bookingBalance(booking, nominal).remaining) continue
      httpClient.get<ClientWithMemberships>(`${API_URL}/clients/${booking.client.id}`, { signal: controller.signal })
        .then(({ data }) => setMemberships(prev => ({ ...prev, [booking.id]: (data.memberships ?? []).filter(m =>
          isUuid(m.id) && isMembershipActive(m) && (!m.serviceId || m.serviceId === lesson.service.id) &&
          (m.type === 'deposit' || m.type === 'fixed_lessons' && m.remainedLessons > 0 && !bookingBalance(booking, nominal).paid)) })))
        .catch(cause => { if (!controller.signal.aborted) setError(toHttpError(cause).message) })
    }
    return () => controller.abort()
  }, [lesson, nominal, permissions])
  const active = lesson.bookings.filter(b => choices[b.id].attended)
  const money = active.flatMap(b => choices[b.id].receipts)
  const collected = money.reduce((sum, r) => sum + cents(r.amount), 0)
  const total = active.reduce((sum, b) => sum + (choices[b.id].membershipId ? 0 : cents(summary(b).remaining)), 0)
  const debt = total - active.filter(b => !choices[b.id].membershipId)
    .flatMap(b => choices[b.id].receipts).reduce((sum, r) => sum + cents(r.amount), 0)
  const visit = active.some(b => choices[b.id].membershipId && !b.isPaid)
  const deposit = active.some(b => b.membership?.type === 'deposit' || memberships[b.id]?.some(m => m.id === choices[b.id].membershipId && m.type === 'deposit'))
  const hasPaidAbsence = lesson.bookings.some(b => !choices[b.id].attended && (b.membership || summary(b).paid > 0))
  const valid = !hasPaidAbsence && active.length > 0 && active.every(b => {
    const receipts = choices[b.id].receipts
    const selected = memberships[b.id]?.find(m => m.id === choices[b.id].membershipId)
    const depositCharge = cents(summary(b).remaining) - receipts.reduce((sum, r) => sum + cents(r.amount), 0)
    if (selected?.type === 'deposit' && (depositCharge <= 0 || depositCharge > cents(Number(selected.remainingUnits)))) return false
    return (!b.membership || choices[b.id].membershipId) && receipts.every(r => r.amount > 0 && methods.options.some(o => o.value === (r.method ?? methods.options[0]?.value))) &&
      receipts.reduce((sum, r) => sum + cents(r.amount), 0) <= cents(summary(b).remaining)
  }) && (!payer || active.some(b => b.client.id === payer))
  function update(b: Booking, patch: Partial<Choice>) {
    setChoices(prev => ({ ...prev, [b.id]: { ...prev[b.id], ...patch } }))
  }
  async function save() {
    if (lock.current || !valid || !isUuid(lesson.id) || !permissions.canWrite('SCHEDULE')) return
    lock.current = true
    setBusy(true)
    setError(undefined)
    try {
      const participants = lesson.bookings.map(b => {
        const { attended, membershipId, receipts } = choices[b.id]
        const replacement = b.membership && membershipId !== b.membership.id
        return { bookingId: b.id, attended, membershipId: attended && !replacement ? membershipId : undefined,
          receipts: attended ? receipts.map(r => ({ ...r, method: r.method ?? methods.options[0]?.value, payerId: payer })) : [] }
      })
      const membershipReplacements = active.filter(b => b.membership && choices[b.id].membershipId !== b.membership.id)
        .map(b => ({ bookingId: b.id, membershipId: choices[b.id].membershipId }))
      const { data } = await httpClient.post<Lesson>(`${API_URL}/lessons/${lesson.id}/complete`, {
        requestId: requestId.current, participants, ...(membershipReplacements.length ? { membershipReplacements } : {}),
      })
      for (const resource of ['clients', 'memberships', 'lessons', 'bookings', 'payments', 'cash-transactions', 'cashbox-balance', 'dashboard'])
        void invalidate({ resource, invalidates: ['all'] })
      window.dispatchEvent(new Event('cash-desk-paid'))
      void message.success('Занятие проведено')
      onSaved(data)
    } catch (cause) { setError(toHttpError(cause).message) }
    finally { lock.current = false; setBusy(false) }
  }
  return <Modal open title="Провести занятие" width={600} confirmLoading={busy} maskClosable={!busy} keyboard={!busy} closable={!busy}
    onCancel={() => { if (!lock.current) onClose() }} cancelText="Назад" cancelButtonProps={{ disabled: busy }}
    okText={collected ? 'Оплатить и провести занятие' : deposit ? 'Списать с депозита и провести' : visit ? 'Списать посещение и провести' : 'Подтвердить проведение'}
    okButtonProps={{ disabled: !valid || !permissions.canWrite('SCHEDULE') || Boolean(collected && !canPay) }} onOk={() => void save()}>
    <div className="lesson-settlement">
      <Typography.Text strong>{lesson.service.title || lesson.service.name}</Typography.Text>
      {lesson.trainer && <Typography.Text>Тренер · {lesson.trainer.name}</Typography.Text>}
      {lesson.bookings.map(b => {
        const { cost, paid, remaining } = summary(b)
        const choice = choices[b.id]
        const available = memberships[b.id] ?? []
        const name = personName(b.client)
        const selected = available.find(m => m.id === choice.membershipId)
        const depositCharge = remaining - choice.receipts.reduce((sum, receipt) => sum + receipt.amount, 0)
        const editable = choice.attended && !b.membership && remaining > 0
        const paidMethods = b.payments?.filter(p => p.status === 'PAID').map(p => paymentMethods.find(m => m.value === p.method)?.label).filter(Boolean).join(', ')
        const base = canPay && remaining ? [{ amount: remaining }] : []
        return <div key={b.id} className="lesson-settlement">
          {lesson.bookings.length === 1 ? <Typography.Text strong>{name}</Typography.Text>
            : <Checkbox checked={choice.attended} disabled={busy}
              onChange={event => update(b, { attended: event.target.checked })}>{name} · Присутствует</Checkbox>}
          <div>Цена {rubles(nominal)} · Скидка {rubles(Math.max(0, nominal - cost))} · Итого {rubles(cost)}</div>
          {b.membership ? <div>{b.membership.type === 'deposit' ? `Депозит · ${rubles(b.membership.remainingUnits)}`
            : `Абонемент · Осталось ${b.membership.remainedLessons} посещений`}{b.isPaid && ' · Уже списано'}</div>
            : <div>Внесено {rubles(paid)}{paidMethods && ` · ${paidMethods}`} · Остаток {rubles(remaining)}</div>}
          {!choice.attended && (b.membership || paid > 0) && <Alert type="warning" message="Сначала согласуйте отмену оплаченного участника" />}
          {choice.attended && b.membership && !b.isPaid && !isMembershipActive(b.membership) && <LessonMembershipReplacement
            booking={b} serviceId={lesson.service.id} value={choice.membershipId === b.membership.id ? undefined : choice.membershipId}
            disabled={busy} onChange={membershipId => update(b, { membershipId: membershipId ?? b.membership?.id })} />}
          {editable && available.length > 0 && <Select aria-label={`Абонемент или депозит для ${name}`} disabled={busy}
            value={choice.membershipId ?? 'money'} onChange={value => {
              const member = available.find(m => m.id === value)
              const extra = member?.type === 'deposit' ? Math.max(0, remaining - Number(member.remainingUnits)) : 0
              update(b, { membershipId: member?.id, receipts: !member ? base : extra && canPay ? [{ amount: extra }] : [] })
            }}
            options={[{ value: 'money', label: 'Деньги или задолженность' }, ...available.map(m => ({ value: m.id,
              label: m.type === 'deposit' ? `Депозит · ${rubles(m.remainingUnits)}` : `Абонемент · ${m.remainedLessons} посещений` }))]} />}
          {editable && selected?.type === 'deposit' && <div>
            Списать с депозита {rubles(depositCharge)}
            {depositCharge > Number(selected.remainingUnits) && <Alert type="warning" message="Недостаточно средств на депозите. Укажите доплату." />}
          </div>}
          {editable && (!choice.membershipId || selected?.type === 'deposit') && canPay && <>
            {choice.receipts.map((r, i) => <div className="lesson-settlement-row" key={i}>
              <Select aria-label="Способ оплаты" value={r.method ?? methods.options[0]?.value} options={methods.options} disabled={busy}
                onChange={method => update(b, { receipts: choice.receipts.map((item, j) => i === j ? { ...item, method } : item) })} />
              <InputNumber aria-label="Сумма оплаты" min={0.01} max={remaining} precision={2} value={r.amount} disabled={busy}
                onChange={amount => update(b, { receipts: choice.receipts.map((item, j) => i === j ? { ...item, amount: amount ?? 0 } : item) })} />
            </div>)}
            <div className="lesson-settlement-row">
              <Button disabled={busy} onClick={() => update(b, { receipts: choice.receipts.length ? [] : selected?.type === 'deposit'
                ? [{ amount: Math.max(0, remaining - Number(selected.remainingUnits)) }] : base })}>
                {selected?.type === 'deposit' ? choice.receipts.length ? 'Убрать доплату' : 'Добавить доплату'
                  : choice.receipts.length ? 'Оставить долг' : 'Принять оплату'}</Button>
              {choice.receipts.length > 1 && <Button disabled={busy} onClick={() => update(b, { receipts: choice.receipts.slice(0, -1) })}>Убрать способ</Button>}
              {choice.receipts.length > 0 && <Button disabled={busy} onClick={() => update(b, { receipts: [...choice.receipts, {
                amount: Math.max(0, remaining - choice.receipts.reduce((s, item) => s + item.amount, 0)) }] })}>Добавить способ</Button>}
            </div>
          </>}
        </div>
      })}
      {active.length > 1 && collected > 0 && <Select aria-label="Плательщик" placeholder="Каждый платит за себя" allowClear value={payer} disabled={busy}
        onChange={setPayer} options={active.map(b => ({ value: b.client.id, label: `За группу платит ${personName(b.client)}` }))} />}
      {!active.length && <Alert type="info" message="Отметьте присутствующих. Для общей неявки выберите «Неявка» в карточке." />}
      {methods.error && <Alert type="error" message={methods.error} action={<Button onClick={methods.retry}>Повторить</Button>} />}
      {!total && !visit && !deposit && <Typography.Text>Занятие полностью предоплачено</Typography.Text>}
      {collected > 0 && <strong>В кассу клуба {rubles(collected / 100)}</strong>}
      {debt > 0 && !canPay && <Alert type="info" message="Для приёма оплаты требуется полный доступ к кассе" />}
      {debt > 0 && <Alert type="warning" message={`Задолженность после проведения ${rubles(debt / 100)}`} />}
      {debt < 0 && <Alert type="error" message="Сумма превышает остаток" />}
      {error && <Alert type="error" showIcon message={error} />}
    </div>
  </Modal>
}
