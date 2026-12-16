import { Alert, App, Button, Card, Collapse, DatePicker, Form, Input, InputNumber, Space, Spin, Typography } from 'antd'
import dayjs from 'dayjs'
import ruDatePicker from 'antd/es/date-picker/locale/ru_RU'
import { DateTime } from 'luxon'
import { useEffect, useRef, useState } from 'react'
import { EntryOverlay } from '../../components/EntryOverlay'
import { ResponsiveTable } from '../../components/ResponsiveTable'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { getIdentity } from '../../authStorage'
import { isUuid } from '../../uuid'
import { channelLabel, paymentMethods } from '../payments/methods'
import { cashTime, currency, expenseCategories } from './shared'

type ChannelBalance = { cashbox: string; method: string; closing: string }
type CountedBalance = { cashbox: string; method: string; expected: string; actual: string }
type ExpenseGroup = { category: keyof typeof expenseCategories | 'REFUND' | 'ACQUIRING'; amount: string }
type Report = {
  complete: boolean
  balances: ChannelBalance[]
  revenue: { main: string; boarding: string }
  expenses: ExpenseGroup[]
  membershipReserve: string
  reconciliation: { id: string; actorName: string; createdAt: string; details: { balances: CountedBalance[]; notes: string | null } } | null
  historical: { at: string; balances: ChannelBalance[] } | null
}

const rowKey = (row: { cashbox: string; method: string }) => `${row.cashbox}:${row.method}`
const boxLabel = (cashbox: string) => cashbox === 'BOARDING' ? 'Касса постоя' : 'Касса клуба'
const moscowMonth = () => DateTime.now().setZone('Europe/Moscow').toFormat('yyyy-MM')

export function MonthlyReconciliation({ writable, refresh }: { writable: boolean; refresh: number }) {
  const [pickedMonth, setMonth] = useState<string>()
  const period = pickedMonth ?? moscowMonth()
  const [year, month] = period.split('-').map(Number)
  const [result, setResult] = useState<{ key: string; report?: Report; error?: string }>()
  const [open, setOpen] = useState(false)
  const [adjusting, setAdjusting] = useState<ChannelBalance>()
  const [version, setVersion] = useState(0)
  const key = `${period}:${version}:${refresh}`
  const loading = result?.key !== key
  const report = loading ? undefined : result.report
  const error = loading ? undefined : result.error
  useEffect(() => {
    const controller = new AbortController()
    httpClient.get<Report>(`${API_URL}/finance/monthly-reconciliation`, { params: { year, month }, signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setResult({ key, report: data }) })
      .catch(cause => { if (!controller.signal.aborted) setResult({ key, error: toHttpError(cause).message }) })
    return () => controller.abort()
  }, [year, month, key])
  const saved = report?.reconciliation
  const previous = report?.historical
  const rows = report?.balances.filter(row => row.method !== 'UNSPECIFIED') ?? []
  const canAdjust = writable && getIdentity()?.role === 'OWNER'
  return <>
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Space wrap>
        <DatePicker picker="month" locale={ruDatePicker} value={dayjs(`${period}-01`)} format="MM.YYYY" allowClear={false}
          aria-label="Месяц сверки" disabledDate={date => date.format('YYYY-MM') > moscowMonth()}
          onChange={date => { if (date) setMonth(date.format('YYYY-MM')) }} />
        {writable && <Button onClick={() => setOpen(true)} disabled={loading || !report?.complete}>Внести фактические остатки</Button>}
      </Space>
      {loading && <Spin />}
      {error && <Alert type="error" message={error} action={<Button onClick={() => setVersion(value => value + 1)}>Повторить</Button>} />}
      {report && !loading && <>
        <Space direction="vertical">
          <Typography.Text>Выручка клуба <strong>{currency(report.revenue.main)}</strong></Typography.Text>
          <Typography.Text>Выручка постоя <strong>{currency(report.revenue.boarding)}</strong></Typography.Text>
          <Typography.Text>Стоимость оставшихся занятий <strong>{currency(report.membershipReserve)}</strong></Typography.Text>
        </Space>
        <Card size="small" title="Расходы по категориям">
          {report.expenses.length === 0 ? <Typography.Text type="secondary">Расходов за месяц нет</Typography.Text> :
            <Collapse key={period} ghost items={report.expenses.map(({ category, amount }) => ({
              key: category, label: <Space wrap>{category === 'ACQUIRING' ? 'Эквайринг' : category === 'REFUND' ? 'Возвраты' : expenseCategories[category]} <strong>{currency(amount)}</strong></Space>,
              children: <ExpenseDetails year={year} month={month} category={category} />,
            }))} />}
        </Card>
        {saved && <Typography.Text>Сверено {cashTime(saved.createdAt)} · {saved.actorName}{saved.details.notes ? ` · ${saved.details.notes}` : ''}</Typography.Text>}
        {!saved && previous && <Typography.Text>Снимок прежнего закрытия от {cashTime(previous.at)}</Typography.Text>}
        <ResponsiveTable rowKey={rowKey} dataSource={rows} pagination={false} columns={[
          { title: 'Касса', render: (_, row) => boxLabel(row.cashbox) },
          { title: 'Канал', dataIndex: 'method', render: channelLabel },
          { title: 'По учёту', dataIndex: 'closing', render: currency },
          ...((saved || previous) ? [
            ...(saved ? [{ title: 'Учёт при сверке', render: (_: unknown, row: ChannelBalance) => {
              const balance = saved.details.balances.find(item => rowKey(item) === rowKey(row))
              return balance ? currency(balance.expected) : '—'
            } }] : []),
            { title: saved ? 'Факт сверки' : 'По снимку', render: (_: unknown, row: ChannelBalance) => {
              const balance = saved?.details.balances.find(item => rowKey(item) === rowKey(row))
              const old = previous?.balances.find(item => rowKey(item) === rowKey(row))
              const value = saved ? balance?.actual : old?.closing
              return value == null ? '—' : currency(value)
            } },
            { title: 'Разница', render: (_: unknown, row: ChannelBalance) => {
              const balance = saved?.details.balances.find(item => rowKey(item) === rowKey(row))
              const old = previous?.balances.find(item => rowKey(item) === rowKey(row))
              const value = saved ? balance?.actual : old?.closing
              return value == null ? '—' : currency(Number(value) - Number(row.closing))
            } },
          ] : []),
          ...(saved && canAdjust ? [{ key: 'adjust', render: (_: unknown, row: ChannelBalance) => {
            const balance = saved.details.balances.find(item => rowKey(item) === rowKey(row))
            return balance && Number(balance.actual) !== Number(row.closing) && <Button onClick={() => setAdjusting(row)}>Скорректировать</Button>
          } }] : []),
        ]} />
      </>}
    </Space>
    {open && <ReconciliationForm year={year} month={month} rows={rows} onClose={() => setOpen(false)}
      onSave={() => { setOpen(false); setVersion(value => value + 1) }} />}
    {saved && adjusting && <AdjustmentForm reconciliationId={saved.id} row={adjusting}
      actual={saved.details.balances.find(item => rowKey(item) === rowKey(adjusting))?.actual}
      onClose={() => setAdjusting(undefined)} />}
  </>
}

function ExpenseDetails({ year, month, category }: { year: number; month: number; category: ExpenseGroup['category'] }) {
  type Item = { id: string; description: string; date: string; amount: string; cashbox: string; method: string }
  const [page, setPage] = useState(1)
  const [retry, setRetry] = useState(0)
  const key = `${year}:${month}:${category}:${page}:${retry}`
  const [response, setResponse] = useState<{ key: string; data?: Item[]; total?: number; error?: string }>()
  const result = response?.key === key ? response : undefined
  useEffect(() => {
    const request = new AbortController()
    httpClient.get<{ data: Item[]; total: number }>(`${API_URL}/finance/monthly-reconciliation/expenses`, {
      params: { year, month, category, page }, signal: request.signal,
    }).then(({ data }) => { if (!request.signal.aborted) setResponse({ key, ...data }) })
      .catch(cause => { if (!request.signal.aborted) setResponse({ key, error: toHttpError(cause).message }) })
    return () => request.abort()
  }, [year, month, category, page, key])
  if (result?.error) return <Alert type="error" message={result.error} action={<Button onClick={() => setRetry(value => value + 1)}>Повторить</Button>} />
  return <ResponsiveTable rowKey="id" dataSource={result?.data ?? []} loading={!result}
    pagination={{ current: page, pageSize: 10, total: result?.total, onChange: setPage, showSizeChanger: false }}
    columns={[
      { title: 'Дата', dataIndex: 'date', render: cashTime },
      { title: 'На что', dataIndex: 'description' },
      { title: 'Касса и канал', render: (_, row: Item) => `${boxLabel(row.cashbox)} · ${paymentMethods.find(method => method.value === row.method)?.label ?? channelLabel(row.method)}` },
      { title: 'Сумма', dataIndex: 'amount', render: currency },
    ]} />
}

function AdjustmentForm({ reconciliationId, row, actual, onClose }: {
  reconciliationId: string; row: ChannelBalance; actual?: string; onClose: () => void
}) {
  const [form] = Form.useForm<{ reason: string }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const pending = useRef(false)
  const { message } = App.useApp()
  const confirm = async ({ reason }: { reason: string }) => {
    if (pending.current) return
    if (!isUuid(reconciliationId)) { setError('Некорректный идентификатор сверки'); return }
    pending.current = true; setBusy(true); setError(undefined)
    try {
      await httpClient.post(`${API_URL}/finance/monthly-reconciliation/adjust`, {
        reconciliationId, cashbox: row.cashbox, method: row.method, expected: row.closing, reason: reason.trim(),
      })
      window.dispatchEvent(new Event('cash-desk-paid'))
      void message.success('Остаток скорректирован')
      onClose()
    } catch (cause) {
      setError(toHttpError(cause).message)
    } finally { pending.current = false; setBusy(false) }
  }
  return <EntryOverlay variant="drawer" open title="Корректировка остатка" confirmLoading={busy}
    onCancel={() => { if (!pending.current) onClose() }} onOk={() => form.submit()} maskClosable={false}>
    <Typography.Paragraph>{boxLabel(row.cashbox)} · {channelLabel(row.method)}. По учёту {currency(row.closing)}, по сверке {currency(actual)}.</Typography.Paragraph>
    {error && <Alert type="error" message={error} />}
    <Form form={form} layout="vertical" disabled={busy} onFinish={confirm}>
      <Form.Item name="reason" label="Причина корректировки" rules={[{ required: true, whitespace: true, message: 'Укажите причину' }]}>
        <Input.TextArea maxLength={500} />
      </Form.Item>
    </Form>
  </EntryOverlay>
}

function ReconciliationForm({ year, month, rows, onClose, onSave }: {
  year: number; month: number; rows: ChannelBalance[]; onClose: () => void; onSave: () => void
}) {
  const [form] = Form.useForm<{ amounts: Record<string, number>; notes?: string }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [locked, setLocked] = useState(false)
  const pending = useRef(false)
  const submitted = useRef<{ year: number; month: number; notes?: string; requestId: string; balances: { cashbox: string; method: string; actual: number }[] } | undefined>(undefined)
  const { message } = App.useApp()
  const save = async ({ amounts, notes }: { amounts: Record<string, number>; notes?: string }) => {
    if (pending.current) return
    pending.current = true; setBusy(true); setLocked(true); setError(undefined)
    submitted.current ??= { year, month, notes, requestId: crypto.randomUUID(),
      balances: rows.map(row => ({ cashbox: row.cashbox, method: row.method, actual: amounts[rowKey(row)] })) }
    try {
      await httpClient.post(`${API_URL}/finance/monthly-reconciliation`, submitted.current)
      void message.success('Сверка сохранена')
      onSave()
    } catch (cause) {
      const failure = toHttpError(cause)
      setError(failure.message)
      if (failure.statusCode >= 400 && failure.statusCode < 500) {
        submitted.current = undefined; setLocked(false)
      }
    } finally {
      pending.current = false; setBusy(false)
    }
  }
  return <EntryOverlay variant="drawer" open title="Фактические остатки на конец месяца" confirmLoading={busy}
    onCancel={() => { if (!pending.current) onClose() }} onOk={() => form.submit()} maskClosable={false}>
    {error && <Alert type="error" showIcon message={error} />}
    <Form form={form} layout="vertical" disabled={busy || locked} onFinish={save}>
      {rows.map(row => <Form.Item key={rowKey(row)} name={['amounts', rowKey(row)]}
        label={`${boxLabel(row.cashbox)} · ${channelLabel(row.method)}`} extra={`По учёту ${currency(row.closing)}`}
        rules={[{ required: true, type: 'number', min: 0, message: 'Укажите фактический остаток' }]}>
        <InputNumber min={0} precision={2} style={{ width: '100%' }} />
      </Form.Item>)}
      <Form.Item name="notes" label="Комментарий"><Input.TextArea maxLength={2000} /></Form.Item>
    </Form>
  </EntryOverlay>
}
