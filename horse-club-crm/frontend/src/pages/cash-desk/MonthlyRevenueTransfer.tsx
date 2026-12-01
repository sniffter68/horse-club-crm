import { useEffect, useRef, useState } from 'react'
import { Alert, App, Button, Card, Checkbox, Descriptions, Form, InputNumber, Space } from 'antd'
import { DateTime } from 'luxon'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { currency } from './shared'

export type CashboxClosingRow = { cashbox: string; method: string; opening: string; income: string; expense: string; closing: string }
type Cashbox = 'MAIN' | 'BOARDING'
type Channel = { cashboxType: Cashbox; paymentMethod: 'CASH' | 'CARD'; closing: string | null; remaining: string | null; transferred: string | null }
type TransferPlan = { date: string | null; channels: Channel[] }
const titles = { MAIN: 'Основная касса', BOARDING: 'Касса постоя' }
const order = ['MAIN', 'BOARDING'] as const
const url = `${API_URL}/cash/monthly-transfer`
const maxAmount = 9999999999.99
const kopecks = (amount: number | string | null | undefined) => Math.round(Number(amount ?? 0) * 100)

export function MonthlyRevenueTransfer({ period, snapshot, closed, writable, refresh = 0 }: {
  period: string; snapshot?: CashboxClosingRow[]; closed: boolean; writable: boolean; refresh?: number
}) {
  const [year, month] = period.split('-').map(Number)
  const [revision, retry] = useState(0)
  const key = `${period}:${refresh}:${revision}`
  const [result, setResult] = useState<{ key: string; plan?: TransferPlan; error?: string }>()
  const current = result?.key === key ? result : undefined
  const plan = current?.plan
  useEffect(() => {
    if (!closed) return
    const controller = new AbortController()
    void httpClient.get<TransferPlan>(url, { params: { year, month }, signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setResult({ key, plan: data }) })
      .catch(cause => { if (!controller.signal.aborted) setResult({ key, error: toHttpError(cause).message }) })
    return () => controller.abort()
  }, [closed, key, year, month])

  if (!closed && !snapshot?.length) return null
  return <Card size="small" title="Передача выручки владельцу по итогам месяца"
    styles={{ title: { whiteSpace: 'normal', paddingBlock: 8 } }}>
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      {!closed && <Alert type="info" message="Оформление доступно после закрытия месяца" />}
      {closed && !current && <span>Загружаем состояние передачи</span>}
      {current?.error && <Alert type="error" showIcon message={current.error}
        action={<Button onClick={() => retry(value => value + 1)}>Повторить</Button>} />}
      {plan?.date && <span>Дата проводки {DateTime.fromISO(plan.date, { zone: 'Europe/Moscow' }).toFormat('dd.MM.yyyy')}</span>}
      {plan && !plan.date && <Alert type="warning" message="Нет открытой даты для передачи выручки" />}
      {order.map(box => {
        const cash = plan?.channels.find(channel => channel.cashboxType === box && channel.paymentMethod === 'CASH')
        const bank = plan?.channels.find(channel => channel.cashboxType === box && channel.paymentMethod === 'CARD')
        const closing = (channel: Channel | undefined, method: string) => {
          const value = channel?.closing ?? snapshot?.find(row => row.cashbox === box && row.method === method)?.closing
          return value == null ? '—' : currency(value)
        }
        return <Card key={box} size="small" title={titles[box]}>
          <Descriptions size="small" column={1} items={[
            { key: 'cash', label: 'Наличные на конец месяца', children: closing(cash, 'CASH') },
            { key: 'bank', label: 'Безнал на конец месяца', children: closing(bank, 'BANK') },
            ...(cash?.transferred == null ? [] : [{ key: 'cash-transferred', label: 'Передано наличными', children: currency(cash.transferred) }]),
            ...(bank?.transferred == null ? [] : [{ key: 'bank-transferred', label: 'Передано безналом', children: currency(bank.transferred) }]),
          ]} />
          {plan && (cash?.closing == null || bank?.closing == null) && <Alert type="info" message="В снимке закрытия нет остатков по одному или нескольким счетам" />}
          {writable && plan?.date && cash && bank && <TransferForm key={`${period}:${box}`}
            year={year} month={month} cash={cash} bank={bank} onRefresh={() => retry(value => value + 1)} />}
        </Card>
      })}
    </Space>
  </Card>
}

function TransferForm({ year, month, cash, bank, onRefresh }: {
  year: number; month: number; cash: Channel; bank: Channel; onRefresh: () => void
}) {
  const { message } = App.useApp()
  const [cashSelected, selectCash] = useState(false)
  const [bankSelected, selectBank] = useState(false)
  const [change, setChange] = useState<number | null>(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const pending = useRef(false)
  const previous = useRef<{ fingerprint: string; requestId: string } | null>(null)
  const cashAvailable = cash.transferred === null ? kopecks(cash.remaining) : 0
  const bankAvailable = bank.transferred === null ? kopecks(bank.remaining) : 0
  if (cashAvailable <= 0 && bankAvailable <= 0) return null
  const transferCash = cashSelected && cashAvailable > 0
  const transferBank = bankSelected && bankAvailable > 0
  const cashAmount = (cashAvailable - kopecks(change)) / 100
  const bankAmount = bankAvailable / 100
  const valid = (!transferCash || (change !== null && change >= 0 && cashAmount > 0 && cashAmount <= maxAmount))
    && (!transferBank || bankAmount <= maxAmount) && (transferCash || transferBank)

  async function submit() {
    if (pending.current || !valid) return
    pending.current = true
    setBusy(true)
    setError(undefined)
    const payload = { year, month, cashboxType: cash.cashboxType, transferBank,
      ...(transferCash ? { changeToKeep: change, cashAmount } : {}), ...(transferBank ? { bankAmount } : {}) }
    const fingerprint = JSON.stringify(payload)
    if (previous.current?.fingerprint !== fingerprint) previous.current = { fingerprint, requestId: crypto.randomUUID() }
    try {
      await httpClient.post(url, { ...payload, requestId: previous.current.requestId })
      void message.success('Передача выручки владельцу оформлена')
      window.dispatchEvent(new Event('cash-desk-paid'))
      onRefresh()
    } catch (cause) {
      setError(toHttpError(cause).message)
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return <Form layout="vertical" disabled={busy} onFinish={() => void submit()}>
    {cashAvailable > 0 && <Form.Item>
      <Checkbox checked={transferCash} onChange={event => selectCash(event.target.checked)}>Передать наличные · доступно {currency(cashAvailable / 100)}</Checkbox>
    </Form.Item>}
    {transferCash && <Form.Item label="Оставить на размен, ₽" required validateStatus={change === null || cashAmount <= 0 ? 'error' : undefined}
      extra={change !== null && cashAmount > 0 ? `Наличными к передаче ${currency(cashAmount)}` : 'Укажите размен меньше доступного остатка'}>
      <InputNumber aria-label="Оставить на размен, ₽" min={0} max={Math.min(maxAmount, cashAvailable / 100)} precision={2} value={change} onChange={setChange} />
    </Form.Item>}
    {bankAvailable > 0 && <Form.Item>
      <Checkbox checked={transferBank} onChange={event => selectBank(event.target.checked)}>Передать безнал · {currency(bankAmount)}</Checkbox>
    </Form.Item>}
    {error && <Alert type="error" role="alert" showIcon message={error}
      action={<Button onClick={onRefresh}>Обновить сверку</Button>} />}
    <Button type="primary" htmlType="submit" disabled={!valid} loading={busy} style={{ maxWidth: '100%', height: 'auto', whiteSpace: 'normal' }}>
      Оформить передачу владельцу / инкассацию
    </Button>
  </Form>
}
