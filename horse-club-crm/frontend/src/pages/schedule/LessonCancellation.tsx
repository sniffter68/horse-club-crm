import { useEffect, useRef, useState } from 'react'
import { Alert, App, Button, Checkbox, Input, InputNumber, Modal, Select, Spin } from 'antd'
import { useInvalidate } from '@refinedev/core'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { usePermissions } from '../../modulePermissions'
import { isUuid } from '../../uuid'
import { channelOptions, paymentMethods, type CashChannel } from '../payments/methods'
import { rubles } from './lessonPaymentSummary'
import { formatLessonInterval } from './time'
import type { Lesson } from './types'

type Quote = {
  cancelled: boolean
  refundMethod?: CashChannel
  participants: { id: string; name: string; cost: string }[]
  receipts: { id: string; bookingId: string; client: { name: string }; amount: string; method: string; refundExpense?: { amount: string } }[]
  balances: { cashbox: string; method: string; balance: string }[]
}

export function LessonCancellation({ lesson, onClose, onSaved }: { lesson: Lesson; onClose: () => void; onSaved: () => void }) {
  const { message } = App.useApp()
  const permissions = usePermissions()
  const invalidate = useInvalidate()
  const lock = useRef(false)
  const requestId = useRef(crypto.randomUUID())
  const [quote, setQuote] = useState<Quote>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(0)
  const [bookingId, setBookingId] = useState<string>()
  const [method, setMethod] = useState<CashChannel>()
  const [cashbox, setCashbox] = useState('MAIN')
  const [amount, setAmount] = useState<number>()
  const [reason, setReason] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  useEffect(() => {
    if (!isUuid(lesson.id)) return
    const controller = new AbortController()
    httpClient.get<Quote>(`${API_URL}/lessons/${lesson.id}/refund-quote`, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) { setError(undefined); setQuote(data); setMethod(data.refundMethod) }
      })
      .catch(cause => { if (!controller.signal.aborted) setError(toHttpError(cause).message) })
    return () => controller.abort()
  }, [lesson.id, retry])
  const selected = lesson.bookings.filter(b => !bookingId || b.id === bookingId)
  const receipts = quote?.receipts.filter(p => selected.some(b => b.id === p.bookingId)) ?? []
  const paid = receipts.reduce((sum, p) => sum + Math.round(Number(p.amount) * 100), 0) / 100
  const previous = receipts.reduce((sum, p) => sum + Math.round(Number(p.refundExpense?.amount ?? 0) * 100), 0) / 100
  const available = receipts.filter(p => !p.refundExpense).reduce((sum, p) => sum + Math.round(Number(p.amount) * 100), 0) / 100
  const refund = amount ?? available
  const balance = Number(quote?.balances.find(b => b.cashbox === cashbox && b.method === method)?.balance ?? 0)
  const sufficient = !refund || Boolean(method && balance >= refund)
  const valid = quote && !quote.cancelled && permissions.canWrite('SCHEDULE') && (!available || permissions.canWrite('CASHBOX') && reason.trim()
    && refund >= 0 && refund <= available && sufficient && (!refund || confirmed))
  async function save() {
    if (!valid || lock.current) return
    lock.current = true
    setBusy(true)
    setError(undefined)
    try {
      await httpClient.post(`${API_URL}/lessons/${lesson.id}/cancel`, { requestId: requestId.current, bookingId, reason: reason.trim(),
        refund: refund > 0, expectedAvailable: available, refundAmount: refund, confirmed, ...(refund ? { refundMethod: method, refundCashbox: cashbox } : {}) })
      for (const resource of ['schedule', 'lessons', 'memberships', 'bookings', 'clients', 'horses', 'payments', 'cashbox-balance', 'cash-transactions', 'dashboard'])
        void invalidate({ resource, invalidates: ['all'] })
      window.dispatchEvent(new Event('cash-desk-paid'))
      window.dispatchEvent(new Event('lesson-deleted'))
      void message.success(bookingId ? 'Участник отменён' : 'Занятие отменено')
      onSaved()
    } catch (cause) { setError(toHttpError(cause).message) }
    finally { lock.current = false; setBusy(false) }
  }
  return <Modal open title="Отмена занятия" width={560} confirmLoading={busy} keyboard={!busy} maskClosable={!busy} closable={!busy}
    onCancel={() => { if (!lock.current) onClose() }} cancelText="Назад" cancelButtonProps={{ disabled: busy }}
    okText={refund ? `Отменить и вернуть ${rubles(refund)}` : 'Подтвердить отмену'} okButtonProps={{ danger: true, disabled: !valid }}
    onOk={() => void save()}>
    <div className="lesson-settlement">
      <strong>{lesson.service.title || lesson.service.name} · {formatLessonInterval(lesson.startTime, lesson.endTime)}</strong>
      {!isUuid(lesson.id) && <Alert type="error" message="Некорректный идентификатор занятия" />}
      {isUuid(lesson.id) && !quote && !error && <Spin aria-label="Расчёт возврата" />}
      {quote?.cancelled && <Alert type="warning" message="Занятие уже отменено" />}
      {quote && <>
        {lesson.bookings.length > 1 && <Select aria-label="Кого отменить" value={bookingId ?? 'all'} disabled={busy}
          onChange={value => { setBookingId(value === 'all' ? undefined : value); setAmount(undefined); setConfirmed(false) }}
          options={[{ value: 'all', label: 'Всё занятие' }, ...quote.participants.filter(p => lesson.bookings.some(b => b.id === p.id))
            .map(p => ({ value: p.id, label: p.name }))]} />}
        {selected.map(b => <div key={b.id}>{b.client.name} · {rubles(b.costAmount)}
          {b.membership && (b.isPaid || lesson.status !== 'SCHEDULED'
            ? b.membership.type === 'deposit' ? ' · Восстановить депозит' : ' · Восстановить посещение'
            : ' · Снять резерв')}</div>)}
        {!paid && !bookingId && <strong>Вы действительно хотите удалить занятие из расписания?</strong>}
        {receipts.map(p => <div key={p.id}>{p.client.name} · Касса клуба · {paymentMethods.find(m => m.value === p.method)?.label ?? p.method} · {rubles(p.amount)}</div>)}
        {paid > 0 && <div>Оплачено {rubles(paid)} · Возвращено {rubles(previous)} · Доступно {rubles(available)}</div>}
        {available > 0 && <>
          <label>Сумма к возврату
            <InputNumber min={0} max={available} precision={2} value={refund} disabled={busy}
              onChange={value => { setAmount(value ?? undefined); setConfirmed(false) }} />
          </label>
          {refund < available && <Alert type="warning" message={`Удержание ${rubles(available - refund)}. Укажите основание.`} />}
          {refund > 0 && <>
            <div className="lesson-settlement-row">
              <Select aria-label="Касса возврата" value={cashbox} disabled={busy} onChange={value => { setCashbox(value); setConfirmed(false) }}
                options={[{ value: 'MAIN', label: 'Касса клуба' }, { value: 'BOARDING', label: 'Касса постоя' }]} />
              <Select aria-label="Способ возврата" placeholder="Способ возврата" value={method} disabled={busy}
                onChange={value => { setMethod(value); setConfirmed(false) }} options={[...channelOptions]} />
            </div>
            {method && <div>Остаток {rubles(balance)} · После возврата {rubles(balance - refund)}</div>}
            {method && !sufficient && <Alert type="error" message="Недостаточно средств. Выберите другую кассу или канал." />}
            <Checkbox disabled={busy || !sufficient || !permissions.canWrite('CASHBOX')} checked={confirmed} onChange={e => setConfirmed(e.target.checked)}>
              Деньги фактически возвращены клиенту
            </Checkbox>
          </>}
          {!permissions.canWrite('CASHBOX') && <Alert type="warning" message="Для отмены оплаченного занятия нужен полный доступ к кассе" />}
        </>}
        <Input.TextArea aria-label="Причина отмены" placeholder={available ? 'Причина отмены или основание удержания' : 'Причина отмены'} maxLength={300}
          disabled={busy} value={reason} onChange={event => setReason(event.target.value)} />
      </>}
      {error && <Alert type="error" message={error} description={confirmed ? 'Если деньги уже выданы, повторите регистрацию в этом окне. Перед новой выдачей проверьте журнал.' : undefined}
        action={!quote && <Button onClick={() => setRetry(v => v + 1)}>Повторить</Button>} />}
    </div>
  </Modal>
}
