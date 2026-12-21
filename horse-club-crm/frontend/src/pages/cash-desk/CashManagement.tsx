import { channelLabel, channelOptions, type CashChannel } from '../payments/methods'
import { useEffect, useRef, useState } from 'react'
import { Alert, App, Button, Descriptions, Form, Input, InputNumber, Modal, Select, Space } from 'antd'
import { useInvalidate } from '@refinedev/core'
import { EntryOverlay } from '../../components/EntryOverlay'
import { ResponsiveTable } from '../../components/ResponsiveTable'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { cashTime, currency } from './shared'

type Withdrawal = { amount: number; cashboxType: 'MAIN' | 'BOARDING'; paymentMethod: CashChannel }
type ArchivedRow = { cashbox: string; method: string; balance: string; income: string; expense: string }
type Reconciliation = { lastReset: { createdAt: string; actorName: string } | null; archived: ArchivedRow[] }
type WithdrawalPreview = { balance: string; reserve: string; available: string; salaries?: string }

export function CashManagement({ writable }: { writable: boolean }) {
  const [action, setAction] = useState<'reconcile' | 'withdraw'>()
  return <>
    {writable && <Button onClick={() => setAction('withdraw')}>Инкассация</Button>}
    <Button onClick={() => setAction('reconcile')}>Сверка архива кассы</Button>
    {action === 'withdraw' && <WithdrawalForm onClose={() => setAction(undefined)} />}
    {action === 'reconcile' && <CashReconciliation onClose={() => setAction(undefined)} />}
  </>
}

function CashReconciliation({ onClose }: { onClose: () => void }) {
  const [report, setReport] = useState<Reconciliation>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const load = async () => {
    setLoading(true); setError(undefined)
    try { setReport((await httpClient.get<Reconciliation>(API_URL + '/cash/reconciliation')).data) }
    catch (cause) { setError(toHttpError(cause).message) }
    finally { setLoading(false) }
  }
  return <Modal open title="Сверка архива кассы" width={780} onCancel={onClose}
    footer={<Button onClick={onClose}>Закрыть</Button>}>
    <Space direction="vertical" style={{ width: '100%' }}>
      <Alert type="info" showIcon message="Архив для сверки с фактическими остатками"
        description="Суммы рассчитаны по проводкам из архива. Проверьте наличные, карту и выписку банка перед корректировкой рабочего остатка." />
      {!report && <Button onClick={() => void load()} loading={loading}>{error ? 'Повторить' : 'Загрузить архивные остатки'}</Button>}
      {error && <Alert type="error" role="alert" message={error} />}
      {report?.lastReset && <div>Последний сброс {cashTime(report.lastReset.createdAt)} · {report.lastReset.actorName}</div>}
      {report && <ResponsiveTable<ArchivedRow> rowKey={row => row.cashbox + ':' + row.method} dataSource={report.archived} pagination={false}
        locale={{ emptyText: 'Архивных кассовых операций нет' }}
        columns={[
          { title: 'Касса', dataIndex: 'cashbox', render: (box: string) => box === 'BOARDING' ? 'Постоя' : 'Клуба' },
          { title: 'Счёт', dataIndex: 'method', render: channelLabel },
          { title: 'Приход', dataIndex: 'income', render: (amount: string) => currency(amount) },
          { title: 'Расход', dataIndex: 'expense', render: (amount: string) => currency(amount) },
          { title: 'Остаток по архиву', dataIndex: 'balance', render: (amount: string) => currency(amount) },
        ]} />}
    </Space>
  </Modal>
}

function WithdrawalForm({ onClose }: { onClose: () => void }) {
  const { message } = App.useApp()
  const invalidate = useInvalidate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [locked, setLocked] = useState(false)
  const [preview, setPreview] = useState<WithdrawalPreview>()
  const [revision, setRevision] = useState(0)
  const pending = useRef(false)
  const requestId = useRef(crypto.randomUUID())
  const submitted = useRef<(Withdrawal & { requestId: string }) | null>(null)
  const [form] = Form.useForm<Withdrawal>()
  useEffect(() => {
    const controller = new AbortController()
    httpClient.get<WithdrawalPreview>(API_URL + '/cash/withdraw', { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setPreview(data) })
      .catch(cause => { if (!controller.signal.aborted) setError(toHttpError(cause).message) })
    return () => controller.abort()
  }, [revision])
  const submit = async (values: Withdrawal) => {
    if (pending.current) return
    pending.current = true; setBusy(true); setError(undefined); setLocked(true)
    submitted.current ??= { ...values, requestId: requestId.current }
    try {
      await httpClient.post(API_URL + '/cash/withdraw', submitted.current)
      void invalidate({ resource: 'payments', invalidates: ['all'] })
      window.dispatchEvent(new Event('cash-desk-paid'))
      void message.success('Выручка передана владельцу')
      onClose()
    } catch (cause) {
      const failure = toHttpError(cause)
      setError(failure.message)
      if (failure.statusCode >= 400 && failure.statusCode < 500) {
        setLocked(false); submitted.current = null; requestId.current = crypto.randomUUID()
      }
    }
    finally { pending.current = false; setBusy(false) }
  }
  return <EntryOverlay open variant="drawer" title="Выдача владельцу" closable={!busy} keyboard={!busy} maskClosable={false} onCancel={() => { if (!pending.current) onClose() }}
    footer={<Space><Button disabled={busy} onClick={onClose}>Отмена</Button><Button disabled={busy || !preview} type="primary" loading={busy} onClick={() => form.submit()}>Подтвердить выдачу</Button></Space>}>
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      {preview && <Descriptions column={1} size="small" items={[
        { key: 'balance', label: 'Общий баланс', children: currency(preview.balance) },
        { key: 'reserve', label: 'Резерв по абонементам', children: currency(preview.reserve) },
        { key: 'available', label: 'Доступно к выдаче', children: <strong>{currency(preview.available)}</strong> },
        ...(preview.salaries !== undefined ? [{ key: 'salaries', label: 'Начисленная зарплата к выплате', children: currency(preview.salaries) }] : []),
      ]} />}
      {error && <Alert type="error" role="alert" showIcon message={error}
        action={<Button onClick={() => { setError(undefined); setRevision(value => value + 1) }}>Обновить суммы</Button>} />}
      <Form form={form} noValidate layout="vertical" onFinish={submit} disabled={busy || locked} initialValues={{ cashboxType: 'MAIN', paymentMethod: 'CASH' }}>
        <Form.Item name="cashboxType" label="Касса">
          <Select options={[{ value: 'MAIN', label: 'Касса клуба' }, { value: 'BOARDING', label: 'Касса постоя' }]} />
        </Form.Item>
        <Form.Item name="paymentMethod" label="Счёт">
          <Select options={[...channelOptions]} />
        </Form.Item>
        <Form.Item name="amount" label="Сумма выдачи, ₽" rules={[{ required: true, type: 'number', min: 0.01, max: 9999999999.99, message: 'Введите положительную сумму' }]}>
          <InputNumber min={0.01} max={9999999999.99} precision={2} style={{ width: '100%' }} />
        </Form.Item>
      </Form>
    </Space>
  </EntryOverlay>
}

const cashboxOptions = [{ value: 'MAIN', label: 'Касса клуба' }, { value: 'BOARDING', label: 'Касса постоя' }]
type InternalValues = { from?: 'MAIN' | 'BOARDING'; to?: 'MAIN' | 'BOARDING'; amount?: number; main?: number; boarding?: number; comment: string }
export function InternalCashForm({ distribution, balances, onClose }: { distribution: boolean; balances?: { main: string; boarding: string; total: string }; onClose: () => void }) {
  const [form] = Form.useForm<InternalValues>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const pending = useRef(false)
  const requestId = useRef(crypto.randomUUID())
  const submitted = useRef<(InternalValues & { requestId: string }) | undefined>(undefined)
  const [locked, setLocked] = useState(false)
  const { message } = App.useApp()
  const submit = async (values: InternalValues) => {
    if (pending.current) return
    pending.current = true; setBusy(true); setLocked(true); setError(undefined)
    submitted.current ??= { ...values, requestId: requestId.current }
    try {
      await httpClient.post(`${API_URL}/cash/${distribution ? 'initial-distribution' : 'transfer'}`, submitted.current)
      window.dispatchEvent(new Event('cash-desk-paid'))
      void message.success(distribution ? 'Начальные остатки распределены' : 'Перевод проведён')
      onClose()
    } catch (cause) {
      const failure = toHttpError(cause)
      setError(failure.message)
      if (failure.statusCode >= 400 && failure.statusCode < 500) {
        setLocked(false); submitted.current = undefined; requestId.current = crypto.randomUUID()
      }
    } finally { pending.current = false; setBusy(false) }
  }
  const amountField = (name: keyof InternalValues, label: string, min: number) => <Form.Item name={name} label={label} rules={[{ required: true, type: 'number', min, max: 9999999999.99 }]}><InputNumber min={min} max={9999999999.99} precision={2} style={{ width: '100%' }} /></Form.Item>
  return <EntryOverlay open variant="drawer" title={distribution ? 'Первоначальное распределение наличных' : 'Перевод между кассами'} closable={!busy} keyboard={!busy} maskClosable={false} onCancel={() => { if (!pending.current) onClose() }}
    footer={<Space><Button disabled={busy} onClick={onClose}>Отмена</Button><Button type="primary" loading={busy} onClick={() => form.submit()}>Провести</Button></Space>}>
    {balances && <Descriptions column={1} size="small" items={[
      { key: 'main', label: 'Касса клуба', children: currency(balances.main) }, { key: 'boarding', label: 'Касса постоя', children: currency(balances.boarding) }, { key: 'total', label: 'Всего наличных', children: currency(balances.total) },
    ]} />}
    {distribution && <Alert type="info" showIcon message="Распределение выполняется один раз. Введите фактические суммы обеих касс, их итог должен совпадать с общим остатком." />}
    {error && <Alert type="error" role="alert" message={error} />}
    <Form form={form} layout="vertical" onFinish={submit} disabled={busy || locked} initialValues={distribution ? { main: Number(balances?.main), boarding: Number(balances?.boarding), comment: '' } : { from: 'MAIN', to: 'BOARDING', comment: '' }}>
      {distribution ? <>{amountField('main', 'Наличные клуба, ₽', 0)}{amountField('boarding', 'Наличные постоя, ₽', 0)}</> : <>
        <Form.Item name="from" label="Касса-отправитель" rules={[{ required: true }]}><Select options={cashboxOptions} /></Form.Item>
        <Form.Item name="to" label="Касса-получатель" dependencies={['from']} rules={[{ required: true }, ({ getFieldValue }) => ({ validator: (_, value) => value === getFieldValue('from') ? Promise.reject(new Error('Выберите другую кассу')) : Promise.resolve() })]}><Select options={cashboxOptions} /></Form.Item>
        {amountField('amount', 'Сумма, ₽', 0.01)}
      </>}
      <Form.Item name="comment" label="Комментарий" rules={[{ required: true, whitespace: true, max: 500 }]}><Input.TextArea rows={3} maxLength={500} /></Form.Item>
    </Form>
  </EntryOverlay>
}
