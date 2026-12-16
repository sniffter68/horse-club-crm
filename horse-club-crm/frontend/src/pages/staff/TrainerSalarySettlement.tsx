import { Alert, App, Button, Form, InputNumber, Select, Space, Spin, Typography } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { EntryOverlay } from '../../components/EntryOverlay'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { isUuid } from '../../uuid'
import { channelOptions, type CashChannel } from '../payments/methods'
import { currency } from '../cash-desk/shared'

type Source = { cashboxType: 'MAIN' | 'BOARDING'; paymentMethod: CashChannel; amount?: number }
type Values = { sources: Source[] }
type Preview = { revision: string; periods: { month: string; amount: string }[] }
const cashboxes = [{ value: 'MAIN', label: 'Касса клуба' }, { value: 'BOARDING', label: 'Касса постоя' }]
const cents = (amount: number | string | undefined) => Math.round(Number(amount ?? 0) * 100)

export function TrainerSalarySettlement({ trainerId, name, onClose, onSaved }: {
  trainerId: string; name: string; onClose: () => void; onSaved: () => void
}) {
  const [form] = Form.useForm<Values>()
  const sources = Form.useWatch('sources', form) ?? []
  const [preview, setPreview] = useState<Preview>()
  const [version, setVersion] = useState(0)
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [locked, setLocked] = useState(false)
  const submitted = useRef<{ requestId: string; revision: string; sources: Source[] } | undefined>(undefined)
  const pending = useRef(false)
  const { message } = App.useApp()
  const path = `${API_URL}/payroll/trainers/${trainerId}/settlement`
  useEffect(() => {
    const controller = new AbortController()
    if (isUuid(trainerId)) httpClient.get<Preview>(path, { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setPreview(data) })
      .catch(cause => { if (!controller.signal.aborted) setError(toHttpError(cause).message) })
    return () => controller.abort()
  }, [path, trainerId, version])
  const total = sources.reduce((sum, source) => sum + cents(source?.amount), 0)
  const available = preview?.periods.reduce((sum, period) => sum + cents(period.amount), 0) ?? 0
  let left = total
  const allocation = preview?.periods.flatMap(period => {
    const amount = Math.min(left, cents(period.amount))
    left -= amount
    return amount > 0 ? [{ month: period.month, amount }] : []
  })
  const save = async (values: Values) => {
    if (!preview || pending.current || !isUuid(trainerId)) return
    pending.current = true; setBusy(true); setLocked(true); setError(undefined)
    submitted.current ??= { ...values, requestId: crypto.randomUUID(), revision: preview.revision }
    try {
      await httpClient.post(path, submitted.current)
      window.dispatchEvent(new Event('cash-desk-paid'))
      void message.success('Зарплата выплачена')
      onSaved()
    } catch (cause) {
      const failure = toHttpError(cause)
      setError(failure.message)
      if (failure.statusCode >= 400 && failure.statusCode < 500) {
        submitted.current = undefined; setLocked(false)
      }
    } finally { pending.current = false; setBusy(false) }
  }
  return <EntryOverlay variant="drawer" open title={`Выплата зарплаты · ${name}`} maskClosable={false}
    confirmLoading={busy} okText="Выплатить" okButtonProps={{ disabled: !preview || total <= 0 || total > available }}
    onCancel={() => { if (!pending.current) onClose() }} onOk={() => form.submit()}>
    {preview && <Typography.Paragraph>Осталось выплатить по утверждённым ведомостям <strong>{currency(available / 100)}</strong></Typography.Paragraph>}
    {!preview && !error && <Spin />}
    {error && <Alert type="error" showIcon message={error}
      action={!locked && <Button onClick={() => { setError(undefined); setPreview(undefined); setVersion(value => value + 1) }}>Обновить</Button>} />}
    <Form form={form} layout="vertical" disabled={busy || locked || !preview} onFinish={save}
      initialValues={{ sources: [{ cashboxType: 'MAIN', paymentMethod: 'CASH' }] }}>
      <Form.List name="sources">{(fields, { add, remove }) => <>
        {fields.map(field => <Space key={field.key} direction="vertical" style={{ width: '100%', marginBottom: 16 }}>
          <Form.Item name={[field.name, 'cashboxType']} label="Касса" rules={[{ required: true }]}><Select options={cashboxes} /></Form.Item>
          <Form.Item name={[field.name, 'paymentMethod']} label="Канал" rules={[{ required: true }]}><Select options={[...channelOptions]} /></Form.Item>
          <Form.Item name={[field.name, 'amount']} label="Сумма, ₽" rules={[{ required: true, type: 'number', min: 0.01 }]}>
            <InputNumber min={0.01} max={9999999999.99} precision={2} style={{ width: '100%' }} />
          </Form.Item>
          {fields.length > 1 && <Button onClick={() => remove(field.name)}>Убрать источник</Button>}
        </Space>)}
        <Button onClick={() => add({ cashboxType: 'BOARDING', paymentMethod: 'CASH' })} disabled={fields.length >= 6}>Добавить источник</Button>
      </>}</Form.List>
    </Form>
    {total > available ? <Alert type="warning" message="Сумма превышает начисленный остаток" /> :
      !!allocation?.length && <Space direction="vertical" style={{ marginTop: 16 }}>
        <Typography.Text strong>Погашение по месяцам</Typography.Text>
        {allocation.map(({ month, amount }) => <Typography.Text key={month}>{month.split('-').reverse().join('.')} · {currency(amount / 100)}</Typography.Text>)}
      </Space>}
  </EntryOverlay>
}
