import { useEffect, useRef, useState } from 'react'
import { Alert, App, DatePicker, Form, Radio, Select, Typography } from 'antd'
import dayjs from 'dayjs'
import { DateTime } from 'luxon'
import ruDatePicker from 'antd/es/date-picker/locale/ru_RU'
import { EntryOverlay } from '../../components/EntryOverlay'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { isUuid } from '../../uuid'
import { cashTime, currency } from '../cash-desk/shared'
import { channelLabel } from '../payments/methods'

type Statement = { id: string; name: string; amount: string }
type Expense = { id: string; description: string; amount: string; date: string; paymentMethod: string }

export function ReconcileTrainerPayment({ month, statements, onClose, onSaved }: {
  month: string; statements: Statement[]; onClose: () => void; onSaved: () => void
}) {
  const { message } = App.useApp()
  const currentMonth = DateTime.now().setZone('Europe/Moscow').toFormat('yyyy-MM')
  const [expenseMonth, setExpenseMonth] = useState(month < currentMonth ? dayjs(month + '-01').add(1, 'month').format('YYYY-MM') : month)
  const [statementIds, setStatementIds] = useState<string[]>(statements.length === 1 ? [statements[0].id] : [])
  const [expenseId, setExpenseId] = useState<string>()
  const [mode, setMode] = useState<'expense' | 'confirmation'>('expense')
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [expenseError, setExpenseError] = useState<string>()
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const pending = useRef(false)
  useEffect(() => {
    if (mode !== 'expense') return
    const controller = new AbortController()
    void Promise.resolve().then(async () => {
      if (controller.signal.aborted) return
      setLoading(true); setExpenseError(undefined); setExpenses([])
      try {
        const { data } = await httpClient.get<Expense[]>(API_URL + '/payroll/statements/reconciliation-expenses',
          { params: { month: expenseMonth }, signal: controller.signal })
        if (!controller.signal.aborted) setExpenses(data)
      } catch (cause) {
        if (!controller.signal.aborted) setExpenseError(toHttpError(cause).message)
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    })
    return () => controller.abort()
  }, [expenseMonth, mode])
  const total = statements.filter(row => statementIds.includes(row.id)).reduce((sum, row) => sum + Number(row.amount), 0)
  const save = async () => {
    if (pending.current) return
    if (!statementIds.length || !statementIds.every(isUuid) || (mode === 'expense' && (!expenseId || !isUuid(expenseId)))) {
      setError('Проверьте выбранные ведомости и расход')
      return
    }
    pending.current = true; setBusy(true); setError(undefined)
    try {
      await httpClient.post(API_URL + '/payroll/statements/reconcile', { statementIds, expenseId: mode === 'expense' ? expenseId : undefined })
      void message.success('Выплата зачтена')
      onSaved()
    } catch (cause) { setError(toHttpError(cause).message) }
    finally { pending.current = false; setBusy(false) }
  }
  return <EntryOverlay variant="drawer" open title="Зачесть уже проведённую выплату из кассы"
    onCancel={() => { if (!pending.current) onClose() }} onOk={() => void save()} okText="Зачесть выплату" cancelText="Отмена"
    confirmLoading={busy} maskClosable={false} okButtonProps={{ disabled: !statementIds.length || mode === 'expense' && !expenseId }}>
    {error && <Alert type="error" showIcon role="alert" message={error} />}
    <Form layout="vertical" disabled={busy}>
      <Form.Item label="Ведомости">
        <Select aria-label="Ведомости для зачёта" mode="multiple" value={statementIds} onChange={setStatementIds}
          options={statements.map(row => ({ value: row.id, label: row.name + ' · ' + currency(row.amount) }))} />
      </Form.Item>
      <Typography.Paragraph>Общая сумма ведомостей <strong>{currency(total)}</strong></Typography.Paragraph>
      <Form.Item label="Как подтвердить выплату">
        <Radio.Group value={mode} onChange={event => {
          setMode(event.target.value === 'confirmation' ? 'confirmation' : 'expense')
          setExpenseId(undefined)
        }}>
          <Radio value="expense">Связать с расходом кассы</Radio>
          <Radio value="confirmation">Подтвердить выплату без привязки</Radio>
        </Radio.Group>
      </Form.Item>
      {mode === 'expense' && <>
        <Form.Item label="Месяц кассового расхода">
          <DatePicker aria-label="Месяц кассового расхода" picker="month" locale={ruDatePicker} allowClear={false}
            value={dayjs(expenseMonth + '-01')} disabledDate={date => date.format('YYYY-MM') > currentMonth}
            onChange={value => { if (value) { setExpenseId(undefined); setExpenseMonth(value.format('YYYY-MM')) } }} />
        </Form.Item>
        {expenseError && <Alert type="error" role="alert" message={expenseError} />}
        <Form.Item label="Кассовый расход" extra="Сумма расхода должна совпадать с общей суммой ведомостей.">
          <Select aria-label="Кассовый расход" loading={loading} showSearch optionFilterProp="label" value={expenseId}
            onChange={setExpenseId} notFoundContent="Подходящих расходов за месяц нет"
            options={expenses.map(row => ({ value: row.id, label: [cashTime(row.date), row.description, currency(row.amount), channelLabel(row.paymentMethod)].join(' · ') }))} />
        </Form.Item>
      </>}
      <Alert type="info" showIcon message="Ведомости будут отмечены выплаченными. Остаток кассы сохранится." />
    </Form>
  </EntryOverlay>
}
