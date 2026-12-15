import { channelLabel, channelOptions, type CashChannel } from '../payments/methods'
import { useRef, useState } from 'react'
import { Alert, App, Button, Form, InputNumber, Modal, Select, Space } from 'antd'
import { useInvalidate } from '@refinedev/core'
import { EntryOverlay } from '../../components/EntryOverlay'
import { ResponsiveTable } from '../../components/ResponsiveTable'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { cashTime, currency } from './shared'

type Withdrawal = { amount: number; cashboxType: 'MAIN' | 'BOARDING'; paymentMethod: CashChannel }
type ArchivedRow = { cashbox: string; method: string; balance: string; income: string; expense: string }
type Reconciliation = { lastReset: { createdAt: string; actorName: string } | null; archived: ArchivedRow[] }

export function CashManagement({ writable }: { writable: boolean }) {
  const [action, setAction] = useState<'reconcile' | 'withdraw'>()
  return <>
    {writable && <Button onClick={() => setAction('withdraw')}>Инкассация / Снятие выручки</Button>}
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
  const pending = useRef(false)
  const requestId = useRef(crypto.randomUUID())
  const submitted = useRef<(Withdrawal & { requestId: string }) | null>(null)
  const [form] = Form.useForm<Withdrawal>()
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
  return <EntryOverlay open variant="drawer" title="Инкассация / Снятие выручки" closable={!busy} keyboard={!busy} maskClosable={false} onCancel={() => { if (!pending.current) onClose() }}
    footer={<Space><Button disabled={busy} onClick={onClose}>Отмена</Button><Button disabled={busy} type="primary" loading={busy} onClick={() => form.submit()}>Передать выручку</Button></Space>}>
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Alert type="info" showIcon message="Передача выручки владельцу" description="Сумма уменьшит остаток выбранного счёта. Операция сохранится в кассовой книге." />
      {error && <Alert type="error" role="alert" showIcon message={error} />}
      <Form form={form} noValidate layout="vertical" onFinish={submit} disabled={busy || locked} initialValues={{ cashboxType: 'MAIN', paymentMethod: 'CASH' }}>
        <Form.Item name="cashboxType" label="Касса">
          <Select options={[{ value: 'MAIN', label: 'Касса клуба' }, { value: 'BOARDING', label: 'Касса постоя' }]} />
        </Form.Item>
        <Form.Item name="paymentMethod" label="Счёт">
          <Select options={[...channelOptions]} />
        </Form.Item>
        <Form.Item name="amount" label="Сумма инкассации, ₽" rules={[{ required: true, type: 'number', min: 0.01, max: 9999999999.99, message: 'Введите положительную сумму' }]}>
          <InputNumber min={0.01} max={9999999999.99} precision={2} style={{ width: '100%' }} />
        </Form.Item>
      </Form>
    </Space>
  </EntryOverlay>
}
