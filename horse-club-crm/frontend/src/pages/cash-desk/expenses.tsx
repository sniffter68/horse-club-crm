import { channelLabel, channelOptions, type CashChannel } from '../payments/methods'
import { EntryOverlay } from '../../components/EntryOverlay'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Alert, App, Button, Card, Checkbox, DatePicker, Form, Input, InputNumber, Segmented, Select, Space, Tag, Typography } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import ruDatePicker from 'antd/es/date-picker/locale/ru_RU'
import { DateTime } from 'luxon'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { ResponsiveTable } from '../../components/ResponsiveTable'
import { cashTime, currency, expenseCategories } from './shared'
import { isUuid } from '../../uuid'
import { getIdentity } from '../../authStorage'
import { useFinancialPeriods } from '../../financialPeriods'

const categoryOptions = Object.entries(expenseCategories).map(([value, label]) => ({ value, label }))
type Expense = { id: string; isPriorPeriodExpense?: boolean; operationType?: string; refundPaymentId?: string; isEncashment?: boolean; amount: string; date: string; category: keyof typeof expenseCategories; description: string; paymentMethod: CashChannel; cashboxType?: 'MAIN' | 'BOARDING'; createdBy: { email: string } }
type Values = { amount: number; cashboxType: 'MAIN' | 'BOARDING'; paymentMethod: CashChannel; category: keyof typeof expenseCategories; description?: string; date: Dayjs; isPriorPeriodExpense: boolean }

export function ExpenseModal({ onClose, expense, variant = 'modal' }: { onClose: () => void; expense?: Expense; variant?: 'modal' | 'drawer' }) {
  const [form] = Form.useForm<Values>()
  const periods = useFinancialPeriods()
  const date = Form.useWatch('date', form) as Dayjs | undefined
  const expenseDay = expense && DateTime.fromISO(expense.date).setZone('Europe/Moscow').toISODate()
  const closedReason = (expense && periods.reason(expense.date)) || (date && periods.reason(date.format('YYYY-MM-DD')))
  const { modal, message } = App.useApp()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const pending = useRef(false)
  const requestId = useRef(crypto.randomUUID())
  const submitted = useRef<Record<string, unknown> | null>(null)
  const [locked, setLocked] = useState(false)
  const close = () => {
    if (pending.current) return
    if (form.isFieldsTouched()) modal.confirm({ title: expense ? 'Закрыть редактирование расхода?' : 'Закрыть внесение расхода?', content: 'Введённые данные будут потеряны.', okText: 'Закрыть', cancelText: 'Продолжить', autoFocusButton: 'cancel', onOk: onClose })
    else onClose()
  }
  const save = async (values: Values) => {
    if (pending.current) return
    const now = DateTime.now().setZone('Europe/Moscow')
    const selectedDay = values.date?.format('YYYY-MM-DD')
    const date = selectedDay === now.toISODate() ? now : DateTime.fromISO(selectedDay, { zone: 'Europe/Moscow' })
    const description = values.description?.trim() || expenseCategories[values.category]
    if (expense) {
      if (!isUuid(expense.id)) { setError('Некорректный идентификатор расхода'); return }
      pending.current = true; setBusy(true); setError(undefined)
      try {
        const payload = expense.category === 'SALARY' ? { isPriorPeriodExpense: values.isPriorPeriodExpense }
          : { ...values, description, date: selectedDay === expenseDay ? undefined : date.toISO() }
        await httpClient.patch(API_URL + '/finance/expenses/' + expense.id, payload)
        window.dispatchEvent(new Event('cash-desk-paid'))
        void message.success('Расход обновлён'); onClose()
      } catch (cause) { setError(toHttpError(cause).message) }
      finally { pending.current = false; setBusy(false) }
      return
    }
    const payload = submitted.current ?? { ...values, description, date: date.toISO(), requestId: requestId.current }
    submitted.current = payload
    pending.current = true; setBusy(true); setLocked(true); setError(undefined)
    try {
      await httpClient.post(`${API_URL}/finance/expenses`, payload)
      window.dispatchEvent(new Event('cash-desk-paid'))
      void message.success('Расход внесён'); onClose()
    } catch (cause) {
      const failure = toHttpError(cause)
      setError(failure.message)
      if (failure.statusCode && failure.statusCode < 500) { submitted.current = null; setLocked(false) }
    } finally { pending.current = false; setBusy(false) }
  }
  return <EntryOverlay variant={variant} open title={expense ? 'Редактирование расхода' : 'Внесение расхода'} onCancel={close} maskClosable={false} okText={expense ? 'Сохранить' : 'Внести расход'} cancelText="Отмена" confirmLoading={busy} okButtonProps={{ disabled: !!closedReason, title: closedReason || undefined }} onOk={() => form.submit()}>
    {closedReason && <Alert type="warning" message={closedReason} />}
    {error && <Alert type="error" role="alert" showIcon message={error} description={locked ? 'Повторите отправку: расход с тем же ключом операции будет учтён один раз.' : undefined} />}
    <Form form={form} layout="vertical" noValidate disabled={busy || locked}
      initialValues={{ isPriorPeriodExpense: expense?.isPriorPeriodExpense ?? false, cashboxType: expense?.cashboxType ?? 'MAIN',
        paymentMethod: expense?.paymentMethod ?? 'CASH', amount: expense ? Number(expense.amount) : undefined, category: expense?.category,
        description: expense?.description, date: dayjs(expenseDay || DateTime.now().setZone('Europe/Moscow').toISODate()) }}
      onFinish={save} scrollToFirstError>
      {expense?.category === 'SALARY' ? <Typography.Paragraph>{expense.description} · {currency(expense.amount)} · {cashTime(expense.date)}</Typography.Paragraph> : <>
        <Form.Item name="amount" label="Сумма (руб.)" rules={[{ required: true, type: 'number', min: 0.01, max: 9999999999.99, message: 'Введите положительную сумму' }]}><InputNumber aria-label="Сумма (руб.)" autoFocus min={0.01} max={9999999999.99} precision={2} style={{ width: '100%' }} /></Form.Item>
        <Form.Item name="cashboxType" label="Касса"><Select options={[{ value: 'MAIN', label: 'Касса клуба' }, { value: 'BOARDING', label: 'Касса постоя' }]} /></Form.Item>
        <Form.Item name="paymentMethod" label="Способ оплаты"><Segmented options={[...channelOptions]} /></Form.Item>
        <Form.Item name="category" label="Шаблон расхода" rules={[{ required: true, message: 'Выберите шаблон расхода' }]}><Select aria-label="Шаблон расхода" options={categoryOptions.filter(option => option.value !== 'SALARY')} /></Form.Item>
        <Form.Item name="description" label="Примечание"><Input.TextArea aria-label="Примечание" maxLength={500} autoSize={{ minRows: 2, maxRows: 6 }} /></Form.Item>
        <Form.Item name="date" label="Дата расхода" rules={[
          { required: true, message: 'Выберите дату расхода' },
          { validator: (_, date: Dayjs | null) => date && (!date.isValid() || date.format('YYYY-MM-DD') > DateTime.now().setZone('Europe/Moscow').toISODate()!)
            ? Promise.reject(new Error('Дата расхода не может быть в будущем')) : Promise.resolve() },
        ]}><DatePicker aria-label="Дата расхода" locale={ruDatePicker} format="DD.MM.YYYY" disabledDate={date => date.format('YYYY-MM-DD') > DateTime.now().setZone('Europe/Moscow').toISODate()!} /></Form.Item>
      </>}
      <Form.Item name="isPriorPeriodExpense" valuePropName="checked"><PriorPeriodExpenseCheckbox /></Form.Item>
    </Form>
  </EntryOverlay>
}

export function PriorPeriodExpenseCheckbox(props: React.ComponentProps<typeof Checkbox>) {
  return <Checkbox {...props}>Расход закрытого периода (за прошлый месяц)</Checkbox>
}

export function ExpenseHistory({ from, to, shiftId, refresh, admin, writable }: { from?: string | null; to?: string | null; shiftId?: string; refresh: number; admin: boolean; writable: boolean }) {
  const periods = useFinancialPeriods()
  const isOwner = getIdentity()?.role === 'OWNER'
  const [editing, setEditing] = useState<Expense>()
  const cancelPending = useRef(false)
  const [cancelling, setCancelling] = useState(false)
  const [params, setParams] = useSearchParams()
  const page = Math.max(1, Number(params.get('expensePage')) || 1)
  const paymentMethod = params.get('expenseMethod') || undefined, category = params.get('expenseCategory') || undefined
  const [result, setResult] = useState<{ data: Expense[]; total: number }>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const [revision, setRevision] = useState(0)
  const { modal, message } = App.useApp()
  const update = (key: string, value?: string) => {
    // Sequential filter changes can precede React's next render. Read the latest
    // committed URL so the second filter does not restore the first one's old value.
    const next = new URLSearchParams(window.location.search)
    if (value) next.set(key, value); else next.delete(key)
    if (key !== 'expensePage') next.set('expensePage', '1')
    setParams(next)
  }
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true); setError(undefined)
    httpClient.get(`${API_URL}/finance/expenses`, { params: { from, to, shiftId, paymentMethod, category, page, pageSize: 20 }, signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) {
        if (page > 1 && data.total <= (page - 1) * 20) update('expensePage', String(Math.max(1, Math.ceil(data.total / 20))))
        else setResult(data)
      } })
      .catch(cause => { if (!controller.signal.aborted) setError(toHttpError(cause).message) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  // URL primitives own filter state.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, shiftId, paymentMethod, category, page, refresh, revision])
  const cancel = (row: Expense) => modal.confirm({ title: 'Отменить расход?', content: `${row.description} · ${currency(row.amount)}. Сумма вернётся в баланс, запись сохранится в учёте как отменённая.`, okText: 'Отменить расход', okButtonProps: { danger: true }, cancelText: 'Сохранить запись', autoFocusButton: 'cancel', onOk: async () => {
    if (cancelPending.current) return
    cancelPending.current = true; setCancelling(true)
    try { if (!isUuid(row.id)) throw new Error('Некорректный идентификатор расхода. Обновите список'); await httpClient.delete(`${API_URL}/finance/expenses/${row.id}`); setRevision(value => value + 1); window.dispatchEvent(new Event('cash-desk-paid')); void message.success('Расход отменён') }
    catch (cause) { setError(toHttpError(cause).message); throw cause }
    finally { cancelPending.current = false; setCancelling(false) }
  } })
  return <Card title="История расходов">
    <Space wrap style={{ marginBottom: 16 }}>
      <Select aria-label="Способ оплаты расходов" placeholder="Все способы оплаты" allowClear value={paymentMethod} style={{ width: 220 }} onChange={value => update('expenseMethod', value)} options={[...channelOptions]} />
      <Select aria-label="Категория расходов" placeholder="Все статьи расходов" allowClear value={category} style={{ width: 220 }} onChange={value => update('expenseCategory', value)} options={categoryOptions} />
      {error && <Button onClick={() => setRevision(value => value + 1)}>Повторить загрузку</Button>}
    </Space>
    {error && <Alert type="error" role="alert" message={error} />}
    <ResponsiveTable<Expense> rowKey="id" loading={loading} dataSource={error ? [] : result?.data ?? []} scroll={{ x: 'max-content' }} locale={{ emptyText: 'За выбранный период расходов нет' }}
      pagination={{ current: page, pageSize: 20, total: error ? 0 : result?.total ?? 0, showSizeChanger: false, onChange: value => update('expensePage', String(value)), showTotal: total => `Всего: ${total}` }} columns={[
        { key: 'date', title: 'Дата', render: (_, row) => cashTime(row.date) },
        { key: 'category', title: 'Статья расхода', render: (_, row) => row.operationType === 'REFUND' ? <Tag className="crm-tag crm-tag--warning">Возврат</Tag> : expenseCategories[row.category] },
        { title: 'На что', key: 'description', render: (_, row) => <Space wrap>{row.description}{row.isPriorPeriodExpense && <Tag color="gold">Расход закрытого периода</Tag>}</Space> },
        { key: 'cashbox', title: 'Касса', render: (_, row) => row.cashboxType === 'BOARDING' ? 'Постоя' : 'Клуба' },
        { key: 'method', title: 'Способ оплаты', render: (_, row) => <Tag>{channelLabel(row.paymentMethod)}</Tag> },
        { key: 'amount', title: 'Сумма', render: (_, row) => <Typography.Text type="danger">−{currency(row.amount)}</Typography.Text> },
        { key: 'author', title: 'Автор записи', render: (_, row) => row.createdBy.email },
        ...(writable ? [{ key: 'actions', title: 'Действия', render: (_: unknown, row: Expense) => row.operationType === 'REFUND' || row.refundPaymentId ? <Tag>Возврат по услуге</Tag> : row.isEncashment ? <Tag>Инкассация</Tag> : <Space wrap>{(row.category !== 'SALARY' || isOwner) && <Button title={periods.reason(row.date)} disabled={cancelling || periods.isClosed(row.date)} onClick={() => setEditing(row)}>Изменить</Button>}{admin && <Button danger title={periods.reason(row.date)} disabled={cancelling || periods.isClosed(row.date)} onClick={() => cancel(row)}>Удалить расход</Button>}</Space> }] : []),
      ]} />
    {editing && <ExpenseModal variant="drawer" expense={editing} onClose={() => setEditing(undefined)} />}
  </Card>
}
