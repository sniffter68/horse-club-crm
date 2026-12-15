import { channelLabel } from '../payments/methods'
import { useEffect, useId, useRef, useState } from 'react'
import { Alert, App, Button, Card, DatePicker, Descriptions, Modal, Select, Space, Typography } from 'antd'
import dayjs from 'dayjs'
import { DateTime } from 'luxon'
import ruDatePicker from 'antd/es/date-picker/locale/ru_RU'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { usePermissions } from '../../modulePermissions'
import { MonthlyRevenueTransfer, type CashboxClosingRow } from './MonthlyRevenueTransfer'
import { CashReceiptsBreakdown, type CashReceiptRow } from './CashReceiptsBreakdown'

type Closing = { isClosed: boolean; closedAt?: string; closedById?: string; cashboxes: Array<{ cashbox: 'MAIN' | 'BOARDING'; opening: string; income: string; expense: string; closing: string; oneOff: string; memberships: string; other: string }>;
  cashChannels?: CashboxClosingRow[];
  ledgerSnapshot?: { cashboxes?: CashboxClosingRow[]; receiptsByMethod?: CashReceiptRow[] };
  recognizedRevenue?: string;
  memberships: { recognizedRevenue: string; remainingMemberships?: number; remainingLessons: number; deferred: string }; warnings: string[]; pendingLessons: number; blockingReason?: string }
type Preview = { key: string; data: Closing; error?: never } | { key: string; data?: never; error: string }
const cashboxTitles = { MAIN: 'Касса клуба', BOARDING: 'Касса постоя' }
const cashboxOrder = ['MAIN', 'BOARDING'] as const
const money = (value?: string | null) => value == null ? '—' : `${Number(value).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} руб.`

export function PeriodClosingButton() {
  const modules = usePermissions()
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  if (!modules.canRead('CASHBOX')) return null
  return <><Button ref={triggerRef} onClick={() => setOpen(true)}>Закрытие смены / месяца</Button><PeriodClosingModal open={open} onClose={() => setOpen(false)} afterClose={() => triggerRef.current?.focus()} /></>
}

export function PeriodClosingModal({ open, onClose, afterClose }: { open: boolean; onClose: () => void; afterClose: () => void }) {
  const { canWrite } = usePermissions()
  const { modal, message } = App.useApp()
  const [type, setType] = useState<'SHIFT' | 'MONTH'>('SHIFT')
  const [dates, setDates] = useState(() => {
    const now = DateTime.now().setZone('Europe/Moscow')
    return { SHIFT: now.minus({ days: 1 }).toISODate()!, MONTH: now.minus({ months: 1 }).startOf('month').toISODate()! }
  })
  const [preview, setPreview] = useState<Preview>()
  const [busy, setBusy] = useState(false)
  const [revision, refresh] = useState(0)
  const lock = useRef(false)
  const statusId = useId()
  const date = dates[type]
  const period = type === 'MONTH' ? date.slice(0, 7) : date
  const key = `${type}:${period}:${revision}`
  const current = preview?.key === key ? preview : undefined
  const data = current?.data
  const error = current?.error
  const loading = !current
  const blockingReason = busy ? 'Закрываем период…'
    : error ? error
    : data?.isClosed ? 'Период закрыт. Редактирование заблокировано.'
    : !canWrite('CASHBOX') ? 'Доступно только для просмотра. Для закрытия периода нужны права на изменение кассы'
    : loading ? 'Проверяем, можно ли закрыть период…'
    : data?.blockingReason
      ?? (data && data.pendingLessons > 0 ? `Отметьте занятия перед закрытием периода. Осталось: ${data.pendingLessons}` : undefined)
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    void httpClient.get<Closing>(`${API_URL}/finance/closing-preview`, { params: { type, ...(type === 'MONTH' ? { month: period } : { date: period }) }, signal: controller.signal })
      .then(response => { if (!controller.signal.aborted) setPreview({ key, data: response.data }) })
      .catch(cause => { if (!controller.signal.aborted) setPreview({ key, error: toHttpError(cause).message }) })
    return () => controller.abort()
  }, [open, type, period, key])
  const channels = data?.cashChannels ?? data?.ledgerSnapshot?.cashboxes ?? []
  const dismiss = () => {
    setPreview(undefined)
    onClose()
  }
  const close = () => {
    if (blockingReason || !data) return
    const dialog = modal.confirm({ title: type === 'SHIFT' ? 'Закрыть выбранный день?' : 'Закрыть выбранный месяц?',
    content: 'Финансовые операции и начисления за этот период будут заблокированы для редактирования. Проверьте сверку обеих касс.',
    okText: 'Закрыть период', cancelText: 'Вернуться к сверке', autoFocusButton: 'cancel',
    onOk: async () => {
      if (lock.current) return
      lock.current = true; setBusy(true)
      dialog.update({ cancelButtonProps: { disabled: true }, keyboard: false })
      try {
        const response = await httpClient.post<Closing>(`${API_URL}/finance/close-period`, { type, ...(type === 'MONTH' ? { month: period } : { date: period }) })
        setPreview({ key, data: response.data }); window.dispatchEvent(new Event('cash-desk-paid')); void message.success(`Период ${DateTime.fromISO(date).setLocale('ru').toFormat(type === 'MONTH' ? 'LLLL yyyy' : 'dd LLLL yyyy')} закрыт`)
      } catch (cause) {
        dialog.update({ content: <Alert role="alert" type="error" message={toHttpError(cause).message} />, okButtonProps: { disabled: true } })
        refresh(value => value + 1)
        throw cause
      }
      finally { lock.current = false; setBusy(false); dialog.update({ cancelButtonProps: { disabled: false }, keyboard: true }) }
    },
    })
  }
  return <Modal open={open} afterClose={afterClose} title="Закрытие смены / месяца" className="period-closing-modal" width={860} onCancel={dismiss} closable={!busy} maskClosable={!busy} keyboard={!busy}
    footer={<div className="period-closing-actions"><Button disabled={busy} onClick={dismiss}>Отмена</Button>
      {data?.isClosed && <Button onClick={() => {
        const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' }))
        const link = document.createElement('a'); link.href = url; link.download = `closing-${type}-${date}.json`; link.click(); URL.revokeObjectURL(url)
      }}>Выгрузить отчёт</Button>}
      <Button type="primary" loading={busy} disabled={Boolean(blockingReason) || !data} aria-describedby={blockingReason ? statusId : undefined} onClick={close}>Подтвердить закрытие периода</Button></div>}>
    <div className="period-closing-controls">
      <Space wrap><Select virtual={false} aria-label="Тип закрытия" value={type} disabled={busy} options={[{ value: 'SHIFT', label: 'Закрыть смену (день)' }, { value: 'MONTH', label: 'Закрыть месяц' }]} onChange={value => {
        setType(value)
        setPreview(undefined)
      }} />
        <DatePicker aria-label="Период закрытия" picker={type === 'MONTH' ? 'month' : 'date'} locale={ruDatePicker} format={type === 'MONTH' ? 'MM.YYYY' : 'DD.MM.YYYY'} allowClear={false} value={dayjs(date)} disabled={busy} onChange={value => {
          if (!value) return
          const nextDate = type === 'MONTH' ? value.startOf('month').format('YYYY-MM-DD') : value.format('YYYY-MM-DD')
          if (nextDate === date) return
          setDates(previous => ({ ...previous, [type]: nextDate }))
          setPreview(undefined)
        }} /></Space>
      <Typography.Text type="secondary">Время Москвы. Смена закрывает выбранный календарный день для всех кассиров.</Typography.Text>
      {blockingReason && <Alert id={statusId} role={error ? 'alert' : 'status'}
        type={error ? 'error' : data?.isClosed ? 'success' : busy || loading ? 'info' : 'warning'}
        showIcon message={blockingReason}
        description={data?.isClosed && data.closedAt ? `Закрыто ${DateTime.fromISO(data.closedAt).setZone('Europe/Moscow').toFormat('dd.MM.yyyy HH:mm')}. Кто закрыл: ${data.closedById ?? '—'}` : undefined}
        action={error && <Button onClick={() => refresh(value => value + 1)}>Повторить</Button>} />}
      {data && !data.pendingLessons && data.warnings?.map(warning => <Alert key={warning} type="warning" showIcon message={warning} />)}
    </div>
    {data && <div className="period-closing-report" role="region" aria-label="Сверка касс" tabIndex={0}>
        <div className="period-closing-cashboxes">{cashboxOrder.map(cashbox => {
          const box = data.cashboxes?.find(item => item.cashbox === cashbox)
          if (!box) return null
          return <Card key={cashbox} size="small" title={cashboxTitles[cashbox]}>
          <Descriptions column={1} size="small" className="tabular-nums" items={[
            { key: 'opening', label: 'Остаток на начало', children: money(box.opening) },
            { key: 'income', label: 'Приход', children: money(box.income) },
            { key: 'oneOff', label: 'Разовые услуги', children: money(box.oneOff) },
            { key: 'memberships', label: 'Абонементы', children: money(box.memberships) },
            { key: 'other', label: 'Прочие поступления', children: money(box.other) },
            { key: 'expense', label: 'Расход, включая выплаты', children: money(box.expense) },
            { key: 'closing', label: 'Остаток на конец', children: <strong>{money(box.closing)}</strong> },
            ...channels.filter(row => row.cashbox === cashbox && row.closing !== null).map(row => ({
              key: row.method, label: channelLabel(row.method), children: row.closing === null ? '—' : money(row.closing),
            })),
          ]} />
        </Card>
        })}</div>
        {channels.some(row => row.cashbox === 'CLUB') && <Card size="small" title="Остатки по клубу">
          <Descriptions column={1} size="small" items={channels.filter(row => row.cashbox === 'CLUB').map(row => ({
            key: row.method, label: channelLabel(row.method), children: row.closing === null ? '—' : money(row.closing),
          }))} />
        </Card>}
        {open && type === 'MONTH' && <MonthlyRevenueTransfer period={period} snapshot={channels}
          closed={data.isClosed} writable={canWrite('CASHBOX')} refresh={revision} />}
        {type === 'MONTH' && <CashReceiptsBreakdown rows={data.ledgerSnapshot?.receiptsByMethod} />}
        <Card size="small" title="Переходящие абонементы"><Descriptions column={1} className="tabular-nums" items={[
          { key: 'revenue', label: type === 'MONTH' ? 'Признанная выручка за месяц' : 'Признанная выручка по абонементам',
            children: money(type === 'MONTH' ? data.recognizedRevenue : data.memberships?.recognizedRevenue) },
          ...(data.memberships?.remainingMemberships === undefined ? [] : [
            { key: 'memberships', label: 'Абонементы с остатком', children: data.memberships.remainingMemberships },
          ]),
          { key: 'lessons', label: 'Предоплаченные занятия', children: `${data.memberships?.remainingLessons ?? 0} шт.` },
          { key: 'deferred', label: 'Переходящая предоплата', children: money(data.memberships?.deferred) },
        ]} /></Card>
    </div>}
  </Modal>
}
