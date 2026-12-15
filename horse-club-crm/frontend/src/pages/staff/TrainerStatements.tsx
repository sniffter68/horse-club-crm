import { useEffect, useRef, useState } from 'react'
import { Alert, App, Button, Card, Collapse, DatePicker, Empty, InputNumber, Modal, Select, Space, Tag, Typography } from 'antd'
import dayjs from 'dayjs'
import { DateTime } from 'luxon'
import { useSearchParams } from 'react-router-dom'
import ruDatePicker from 'antd/es/date-picker/locale/ru_RU'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { wasApiFailureNotified } from '../../apiFeedback'
import { useFinancialPeriods } from '../../financialPeriods'
import { isUuid } from '../../uuid'
import { ResponsiveTable } from '../../components/ResponsiveTable'
import { ReconcileTrainerPayment } from './ReconcileTrainerPayment'
import { usePermissions } from '../../modulePermissions'

type PayoutType = 'ADVANCE' | 'FINAL_SALARY'
type Lesson = { payScheme?: string; fixedPay?: string; commissionPercent?: number; id: string; startTime: string; serviceName: string; nominalPrice: string; trainerPayout: string }
type Statement = { commissionPercent?: number | string; id: string; type: PayoutType; status: 'DRAFT' | 'APPROVED' | 'PAID'; trainer?: { id?: string; name: string; fullName: string } | null; staff?: { fullName: string } | null; periodStart: string; periodEnd: string; accrualMonthClosed?: boolean;
  lessonsCount: number; nominalBase: string; accrued: string; advanceDeducted: string; totalAmount: string; lessonBreakdown: Lesson[] }
const money = (value: string) => `${Number(value).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} руб.`
const statuses = { DRAFT: 'Черновик', APPROVED: 'Утверждено', PAID: 'Выплачено' }
const trainerName = (row: Statement) => row.trainer?.name || row.trainer?.fullName || row.staff?.fullName || 'Требуется привязка тренера'
const lastDay = (month: string) => dayjs(`${month}-01`).endOf('month').format('YYYY-MM-DD')
const validDate = (value: string | null) => value && DateTime.fromISO(value).toISODate() === value ? value : undefined

export function TrainerStatements({ canPay }: { canPay: boolean }) {
  const financial = useFinancialPeriods()
  const modules = usePermissions()
  const writable = modules.canWrite('STAFF_PAYROLL')
  const { message } = App.useApp()
  const [params, setParams] = useSearchParams()
  const urlFrom = validDate(params.get('from'))
  const urlTo = validDate(params.get('to'))
  const month = (urlFrom ?? urlTo)?.slice(0, 7) ?? DateTime.now().setZone('Europe/Moscow').toFormat('yyyy-MM')
  const monthStart = `${month}-01`
  const monthEnd = lastDay(month)
  const urlType = params.get('payoutType')
  const type: PayoutType = urlType === 'FINAL_SALARY' || (urlType !== 'ADVANCE' && urlFrom === monthStart && urlTo === monthEnd)
    ? 'FINAL_SALARY' : 'ADVANCE'
  const validRange = urlFrom && urlTo && urlTo.startsWith(month) && urlFrom <= urlTo
  const from = type === 'ADVANCE' && validRange ? urlFrom : monthStart
  const to = type === 'FINAL_SALARY' ? monthEnd : validRange ? urlTo : `${month}-15`
  useEffect(() => {
    if (params.get('from') === from && params.get('to') === to && params.get('payoutType') === type) return
    const next = new URLSearchParams(params)
    next.set('from', from)
    next.set('to', to)
    next.set('payoutType', type)
    setParams(next, { replace: true })
  }, [params, from, to, type, setParams])
  const selectPeriod = (nextMonth: string, nextType: PayoutType, start = `${nextMonth}-01`, end = nextType === 'ADVANCE' ? `${nextMonth}-15` : lastDay(nextMonth)) => {
    const next = new URLSearchParams(params)
    next.set('from', start)
    next.set('to', end)
    next.set('payoutType', nextType)
    setParams(next)
  }
  const [rows, setRows] = useState<Statement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string>()
  const [version, refresh] = useState(0)
  const [reconciling, setReconciling] = useState(false)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const [confirmation, setConfirmation] = useState<{ row: Statement; pay: boolean }>()
  const [confirmationError, setConfirmationError] = useState<string>()
  const [manualOpen, setManualOpen] = useState(false)
  const [trainers, setTrainers] = useState<Array<{ id: string; name: string }>>([])
  const [manualTrainerId, setManualTrainerId] = useState<string>()
  const [manualAmount, setManualAmount] = useState<number | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    void Promise.resolve().then(() => { if (!controller.signal.aborted) { setLoading(true); setError(undefined); setRows([]) } })
    void httpClient.get<Statement[]>(`${API_URL}/payroll/statements`, { params: { month }, signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setRows(data) })
      .catch(cause => { if (!controller.signal.aborted) setError(toHttpError(cause).message) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [month, version])
  const run = async (operation: () => Promise<unknown>) => {
    if (lock.current) return
    lock.current = true; setBusy(true); setError(undefined)
    try { await operation(); refresh(value => value + 1); window.dispatchEvent(new Event('cash-desk-paid')); void message.success('Ведомость обновлена') }
    catch (cause) { setError(toHttpError(cause).message); throw cause }
    finally { lock.current = false; setBusy(false) }
  }
  const generate = async () => {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError(undefined)
    try {
      const { data } = await httpClient.post<Statement[]>(`${API_URL}/payroll/statements/generate`, { month, type, periodStart: from, periodEnd: to })
      if (data.length === 0) {
        void message.warning('За выбранные даты нет проведённых занятий у активных тренеров. Ведомость не сформирована.')
      } else {
        refresh(value => value + 1)
        void message.success('Ведомость обновлена')
      }
    } catch (cause) {
      const failure = toHttpError(cause)
      if (failure.code === 'TRAINER_STATEMENT_PERIOD_CLOSED') refresh(value => value + 1)
      else setError(failure.message)
      if (!wasApiFailureNotified(failure.message)) void message.error(failure.message)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  const transition = (row: Statement, pay: boolean) => { setConfirmationError(undefined); setConfirmation({ row, pay }) }
  const confirm = async () => {
    if (!confirmation || lock.current) return
    setConfirmationError(undefined)
    try {
      await run(() => { if (!isUuid(confirmation.row.id)) throw new Error('Некорректный идентификатор ведомости'); return httpClient.patch(`${API_URL}/payroll/statements/${confirmation.row.id}/${confirmation.pay ? 'pay' : 'approve'}`) })
      setConfirmation(undefined)
    } catch (cause) { setConfirmationError(toHttpError(cause).message) }
  }
  const visible = rows.filter(row => row.type === type)
  const openManualAdvance = async () => {
    try {
      const { data } = await httpClient.get<{ data: Array<{ id: string; fullName: string; user?: { trainer?: { id: string } } }> }>(`${API_URL}/staff`, { params: { page: 1, pageSize: 100, role: 'TRAINER' } })
      setTrainers(data.data.flatMap(person => person.user?.trainer?.id ? [{ id: person.user.trainer.id, name: person.fullName }] : []))
      setManualTrainerId(undefined); setManualAmount(null); setManualOpen(true)
    } catch (cause) { setError(toHttpError(cause).message) }
  }
  const submitManualAdvance = async () => {
    if (!manualTrainerId || !manualAmount || !Number.isFinite(manualAmount)) return
    await run(() => httpClient.post(`${API_URL}/payroll/statements/manual-advance`, { trainerId: manualTrainerId, month, amount: manualAmount }))
    setManualOpen(false)
  }
  const unpaid = visible.filter(row => row.status !== 'PAID')
  const paymentDate = DateTime.now().setZone('Europe/Moscow').toISODate()!
  const settlementAction = (row: Statement) => {
    if (!writable || row.status === 'PAID') return null
    const pay = row.status === 'APPROVED'
    if (pay && !canPay) return null
    const blockedDate = pay ? paymentDate
      : row.accrualMonthClosed ? undefined
      : [row.periodStart, row.periodEnd].find(financial.isClosed)
    return <Button title={blockedDate ? financial.reason(blockedDate) : undefined}
      disabled={busy || !!blockedDate && financial.isClosed(blockedDate)}
      onClick={() => transition(row, pay)}>{pay ? 'Выплатить из основной кассы' : 'Утвердить'}</Button>
  }
  return <><Card title="Зарплата и выплаты тренерам">
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Typography.Paragraph type="secondary">Индивидуальная ставка тренера от номинальной цены услуги за проведённые занятия. Скидки клиента не уменьшают начисления. Из зарплаты вычитаются выплаченные авансы этого месяца.</Typography.Paragraph>
      {!writable && <Alert type="info" showIcon message="Доступно только для просмотра" />}
      <Space wrap>
        <Select virtual={false} aria-label="Тип ведомости" value={type} disabled={busy} style={{ minWidth: 150 }} onChange={value => selectPeriod(month, value)} options={[{ value: 'ADVANCE', label: 'Аванс' }, { value: 'FINAL_SALARY', label: 'Зарплата' }]} />
        <DatePicker aria-label="Месяц ведомости" picker="month" locale={ruDatePicker} value={dayjs(monthStart)} allowClear={false} disabled={busy} onChange={value => { if (value) selectPeriod(value.format('YYYY-MM'), type) }} />
        <DatePicker.RangePicker aria-label="Период ведомости" locale={ruDatePicker} format="DD.MM.YYYY" allowClear={false} value={[dayjs(from), dayjs(to)]} disabled={busy || type === 'FINAL_SALARY'} disabledDate={date => date.format('YYYY-MM') !== month} onChange={values => { if (values?.[0] && values[1]) selectPeriod(month, type, values[0].format('YYYY-MM-DD'), values[1].format('YYYY-MM-DD')) }} />
        {writable && <Button type="primary" loading={busy} disabled={loading || busy} onClick={() => { void generate() }}>Сформировать ведомость</Button>}
        {writable && type === 'ADVANCE' && <Button disabled={busy || loading} onClick={() => { void openManualAdvance() }}>Ввести аванс вручную</Button>}
        {canPay && unpaid.length > 0 && <Button disabled={busy || loading} onClick={() => setReconciling(true)}>Зачесть уже проведённую выплату из кассы</Button>}
        <Button disabled={busy || loading} onClick={() => refresh(value => value + 1)}>Обновить</Button>
      </Space>
      {error && <Alert role="alert" type="error" showIcon message={error} action={<Button onClick={() => refresh(value => value + 1)}>Повторить</Button>} />}
      <ResponsiveTable<Statement> rowKey="id" loading={loading} dataSource={visible} pagination={{ pageSize: 10 }}
        locale={{ emptyText: <Empty description="Ведомостей пока нет. Выберите период и сформируйте расчёт." /> }} columns={[
          { title: 'Тренер', render: (_, row) => <><strong>{trainerName(row)}</strong><div>{dayjs(row.periodStart.slice(0, 10)).format('DD.MM')}–{dayjs(row.periodEnd.slice(0, 10)).format('DD.MM.YYYY')}</div></> },
          { title: 'Ставка', render: (_, row) => <Space wrap>{[...new Set(row.lessonBreakdown.length ? row.lessonBreakdown.map(lesson => lesson.payScheme === 'FIXED' ? `${money(lesson.fixedPay ?? lesson.trainerPayout)} / занятие` : `${Number(lesson.commissionPercent ?? row.commissionPercent ?? 30)}%`) : [`${Number(row.commissionPercent ?? 30)}%`])].map(rate => <Tag key={rate} color="processing">{rate}</Tag>)}</Space> },
          { title: 'Занятия, шт.', dataIndex: 'lessonsCount' },
          ...(['nominalBase', 'accrued', 'advanceDeducted', 'totalAmount'] as const).map((key, index) => ({ key, title: ['База по номиналу, руб.', 'Начислено, руб.', 'Удержано аванса, руб.', 'К выплате, руб.'][index], render: (_: unknown, row: Statement) => <span className="tabular-nums">{money(row[key])}</span> })),
          { title: 'Статус', render: (_, row) => <Tag color={row.status === 'PAID' ? 'success' : row.status === 'APPROVED' ? 'processing' : 'default'}>{statuses[row.status]}</Tag> },
          { title: 'Детали', render: (_, row) => <Collapse ghost size="small" items={[{ key: row.id, label: 'Показать расчёт', children: row.lessonBreakdown.some(lesson => (lesson as Lesson & { kind?: string }).kind === 'MANUAL_ADVANCE') ? <Typography.Text>Аванс введён вручную: {money(row.totalAmount)}</Typography.Text> : <Space direction="vertical">{row.lessonBreakdown.map(lesson => <div key={lesson.id}>{DateTime.fromISO(lesson.startTime).setZone('Europe/Moscow').toFormat('dd.MM HH:mm')} · {lesson.serviceName}<br /><span className="tabular-nums">{lesson.payScheme === 'FIXED' ? 'Фикс за занятие' : `${money(lesson.nominalPrice)} × ${Number(lesson.commissionPercent ?? row.commissionPercent ?? 30)}%`} → {money(lesson.trainerPayout)}</span></div>)}</Space> }]} /> },
          { key: 'actions', title: 'Действия', render: (_, row) => settlementAction(row) },
        ]} />
    </Space>
  </Card>
    <Modal open={manualOpen} title="Ручной аванс тренеру" onCancel={() => setManualOpen(false)} onOk={() => { void submitManualAdvance() }} okText="Добавить начисление" cancelText="Отмена" confirmLoading={busy} okButtonProps={{ disabled: !manualTrainerId || !manualAmount || manualAmount <= 0 }}>
      <Space direction="vertical" style={{ width: '100%' }}>
        <Typography.Text>Аванс за {dayjs(monthStart).format('MMMM YYYY')}</Typography.Text>
        <Select aria-label="Тренер" placeholder="Выберите тренера" value={manualTrainerId} onChange={setManualTrainerId} options={trainers.map(trainer => ({ value: trainer.id, label: trainer.name }))} />
        <InputNumber aria-label="Сумма аванса" min={0.01} precision={2} value={manualAmount} onChange={setManualAmount} style={{ width: '100%' }} placeholder="Сумма, руб." />
      </Space>
    </Modal>
    {reconciling && canPay && <ReconcileTrainerPayment key={month + type} month={month}
      statements={unpaid.map(row => ({ id: row.id, name: trainerName(row), amount: row.totalAmount }))}
      onClose={() => setReconciling(false)} onSaved={() => { setReconciling(false); refresh(value => value + 1) }} />}
    <Modal open={!!confirmation} title={confirmation?.pay ? 'Выплатить из основной кассы?' : 'Утвердить ведомость?'}
      closable={!busy} maskClosable={!busy} keyboard={!busy} onCancel={() => setConfirmation(undefined)}
      afterOpenChange={open => { if (open) cancelRef.current?.focus() }} footer={<Space><Button ref={cancelRef} disabled={busy} onClick={() => setConfirmation(undefined)}>Отмена</Button><Button disabled={busy} aria-label={confirmation?.pay ? 'Выплатить' : 'Утвердить'} type="primary" loading={busy} onClick={() => { void confirm() }}>{confirmation?.pay ? 'Выплатить' : 'Утвердить'}</Button></Space>}>
      {confirmation && <Typography.Paragraph>{trainerName(confirmation.row)}: {money(confirmation.row.totalAmount)}. {confirmation.pay ? 'Будет создан расход основной кассы. Повторная выплата исключена.' : 'Проверьте детализацию занятий перед утверждением.'}</Typography.Paragraph>}
      {confirmation?.row.accrualMonthClosed && <Typography.Paragraph>
        {confirmation.pay ? `Выплата за закрытый месяц будет проведена ${dayjs(paymentDate).format('DD.MM.YYYY')} как расход прошлого периода.`
          : 'Месяц закрыт. Ведомость будет утверждена на сохранённую сумму.'}
      </Typography.Paragraph>}
      {confirmationError && <Alert role="alert" type="error" showIcon message={confirmationError} />}
    </Modal>
  </>
}
