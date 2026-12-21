import { channelLabel, channelOptions, paymentMethods } from '../payments/methods'
import { useCallback, useEffect, useState } from 'react'
import { Alert, App, Button, Card, Select, Space, Tag } from 'antd'
import { useSearchParams } from 'react-router-dom'
import { LiveSearch } from '../../components/LiveSearch'
import { ResponsiveTable } from '../../components/ResponsiveTable'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { cashTime, currency } from './shared'
import { isUuid } from '../../uuid'
import { PaymentEditDrawer } from '../payments/PaymentEditDrawer'
import type { Payment } from '../payments/types'
import { usePermissions } from '../../modulePermissions'
import { wasApiFailureNotified } from '../../apiFeedback'
import { useFinancialPeriods } from '../../financialPeriods'

interface JournalRow {
  id: string; isPriorPeriodExpense?: boolean; kind: 'INCOME' | 'EXPENSE' | 'ENCASHMENT' | 'ADJUSTMENT' | 'TRANSFER' | 'DISTRIBUTION'; at: string; amount: string; method: string; acquiringFee?: string; netAmount?: string
  cashbox?: 'MAIN' | 'BOARDING'; clientName: string | null; description: string | null; cashier: string | null
}

export function CashJournal({ from, to, shiftId, inactive, refresh, cashboxType }: {
  from: string | null; to: string | null; shiftId?: string; inactive: boolean; refresh: number; cashboxType?: 'MAIN' | 'BOARDING'
}) {
  const { canWrite } = usePermissions()
  const financial = useFinancialPeriods()
  const { message } = App.useApp()
  const [editing, setEditing] = useState<Payment>()
  const [editingId, setEditingId] = useState<string>()
  const edit = async (row: JournalRow) => {
    const id = row.id.replace(/^payment:/, '')
    if (!isUuid(id) || editingId) return
    setEditingId(id)
    try { const { data } = await httpClient.get<Payment>(`${API_URL}/payments/${id}`); setEditing(data) }
    catch (cause) { const failure = toHttpError(cause); if (!wasApiFailureNotified(failure.message)) void message.error(failure.message) }
    finally { setEditingId(undefined) }
  }
  const [params, setParams] = useSearchParams()
  const box = cashboxType || (params.get('cashbox') === 'MAIN' ? 'MAIN' : params.get('cashbox') === 'BOARDING' ? 'BOARDING' : undefined)
  useEffect(() => {
    if (window.location.hash !== '#cash-journal') return
    const frame = requestAnimationFrame(() => {
      const journal = document.getElementById('cash-journal')
      journal?.scrollIntoView({ block: 'start' })
      journal?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  const page = Math.max(1, Number(params.get('page')) || 1)
  const paymentMethod = params.get('method') || '', operationType = params.get('operation') || '', search = params.get('search') || ''
  const source = params.get('source') === 'MEMBERSHIP' ? 'MEMBERSHIP' : ''
  const requestedShift = params.get('journalShift') || ''
  const invalidShift = Boolean(!shiftId && requestedShift && !isUuid(requestedShift))
  const selectedShift = shiftId || (!invalidShift && requestedShift) || undefined
  const [draft, setDraft] = useState(search)
  const [result, setResult] = useState<{ data: JournalRow[]; total: number }>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const [revision, retry] = useState(0)
  const update = useCallback((key: string, value: string) => {
    const next = new URLSearchParams(window.location.search)
    if (value) next.set(key, value); else next.delete(key)
    if (key !== 'page') next.set('page', '1')
    setParams(next)
  }, [setParams])
  // Synchronize the editable search with browser Back/Forward and committed URL filters.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setDraft(search), [search])
  useEffect(() => {
    const controller = new AbortController()
    // Request lifecycle state is scoped to the cancelable network operation.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setError(undefined)
    if (inactive || invalidShift) { setResult({ data: [], total: 0 }); setLoading(false); return }
    setLoading(true)
    httpClient.get<{ data: JournalRow[]; total: number }>(`${API_URL}/finance/journal`, {
      params: { from, to, cashboxType: box, shiftId: selectedShift, page, pageSize: 20, source: source || undefined, paymentMethod: paymentMethod || undefined, operationType: operationType || undefined, search: search || undefined }, signal: controller.signal,
    }).then(({ data }) => {
      if (controller.signal.aborted) return
      if (page > 1 && data.total <= (page - 1) * 20) update('page', String(Math.max(1, Math.ceil(data.total / 20))))
      else setResult(data)
    }).catch(cause => { if (!controller.signal.aborted) setError(toHttpError(cause).message) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  // URL primitives own the journal filters.
  }, [from, to, box, selectedShift, invalidShift, page, paymentMethod, operationType, source, search, inactive, refresh, revision, update])
  return <Card id="cash-journal" tabIndex={-1} title="Кассовая книга" extra={!error && !loading ? `Операций: ${result?.total ?? 0}` : undefined}>
    <Space direction="vertical" size={24} style={{ width: '100%' }}>
      <div className="cash-journal-filters">
        {!cashboxType && <Select aria-label="Касса журнала" value={box || ''} onChange={value => update('cashbox', value)} options={[{ value: '', label: 'Все кассы' }, { value: 'MAIN', label: 'Касса клуба' }, { value: 'BOARDING', label: 'Касса постоя' }]} />}
        <Select aria-label="Основание операции" value={source} onChange={value => update('source', value)} options={[{ value: '', label: 'Все основания' }, { value: 'MEMBERSHIP', label: 'Продажи абонементов' }]} />
        <LiveSearch value={draft} onChange={setDraft} onSearch={value => { if (value !== search) update('search', value) }} aria-label="Поиск по клиенту или комментарию" placeholder="Клиент или комментарий" />
        <Select aria-label="Способ оплаты журнала" value={paymentMethod} onChange={value => update('method', value)} options={[{ value: '', label: 'Все каналы' }, ...channelOptions]} />
        <Select aria-label="Тип операции" value={operationType} onChange={value => update('operation', value)} options={[{ value: '', label: 'Все операции' }, { value: 'INCOME', label: 'Приход' }, { value: 'EXPENSE', label: 'Расход' }, { value: 'ENCASHMENT', label: 'Выдача владельцу' }, { value: 'ADJUSTMENT', label: 'Корректировка' }, { value: 'TRANSFER', label: 'Перевод между кассами' }, { value: 'DISTRIBUTION', label: 'Первоначальное распределение' }]} />
        <JournalShiftFilter value={selectedShift || ''} disabled={Boolean(shiftId)} refresh={refresh} onChange={value => update('journalShift', value)} />
      </div>
      {invalidShift && <Alert type="warning" message="Некорректная смена" action={<Button onClick={() => update('journalShift', '')}>Сбросить смену</Button>} />}
      {error && <Alert role="alert" type="error" showIcon message="Не удалось загрузить журнал" description={error} action={<Button onClick={() => retry(value => value + 1)}>Повторить</Button>} />}
      <ResponsiveTable<JournalRow> className="crm-entity-table payment-journal-table" tableLayout="fixed" size="small" rowKey="id" dataSource={error ? [] : result?.data ?? []} loading={loading}
        locale={{ emptyText: error ? 'Журнал недоступен' : search || paymentMethod || operationType ? 'По выбранным фильтрам операций нет' : 'За выбранный период операций нет' }}
        pagination={{ current: page, pageSize: 20, total: error ? 0 : result?.total ?? 0, showSizeChanger: false, onChange: value => update('page', String(value)), showTotal: total => `Всего: ${total}` }} columns={[
          { key: 'at', title: 'Время', render: (_, row) => cashTime(row.at) },
          { key: 'kind', title: 'Операция', render: (_, row) => <Tag color={row.kind === 'INCOME' ? 'success' : ['ENCASHMENT', 'ADJUSTMENT', 'TRANSFER', 'DISTRIBUTION'].includes(row.kind) ? 'processing' : 'error'}>
            {row.kind === 'TRANSFER' ? 'Перевод' : row.kind === 'DISTRIBUTION' ? 'Распределение' : row.kind === 'ADJUSTMENT' ? 'Корректировка' : row.kind === 'INCOME' ? '+ Приход' : row.kind === 'ENCASHMENT' ? 'Выдача владельцу' : row.isPriorPeriodExpense ? 'Расход закрытого периода' : '− Расход'}
          </Tag> },
          { key: 'cashbox', title: 'Касса', render: (_, row) => row.cashbox === 'BOARDING' ? 'Постоя' : row.cashbox === 'MAIN' ? 'Клуба' : '—' },
          { key: 'client', title: 'Клиент', render: (_, row) => row.clientName || '—' },
          { key: 'description', title: 'Комментарий / основание', dataIndex: 'description' },
          { key: 'amount', title: 'Сумма', render: (_, row) => <div className="tabular-nums">
            <strong className="finance-amount whitespace-nowrap">{['ADJUSTMENT', 'TRANSFER', 'DISTRIBUTION'].includes(row.kind) ? currency(row.amount) : `${row.kind === 'INCOME' ? '+' : '−'}${currency(row.amount)}`}</strong>
            {Number(row.acquiringFee) > 0 && <div><small>Комиссия {currency(row.acquiringFee)} · на р/с {currency(row.netAmount)}</small></div>}
          </div> },
          { key: 'method', title: 'Способ оплаты', render: (_, row) => {
            const method = row.kind === 'INCOME' ? paymentMethods.find(option => option.value === row.method)?.label ?? 'Не указан' : channelLabel(row.method)
            return <Tag color={row.method === 'CASH' ? 'green' : 'blue'}>{method}</Tag>
          } },
          { key: 'cashier', title: 'Администратор', render: (_, row) => row.cashier || 'Ранее внесённая операция' },
          { key: 'edit', title: 'Действия', render: (_, row) => row.kind === 'INCOME' && canWrite('CASHBOX') && <Button size="small" title={financial.reason(row.at)} disabled={financial.isClosed(row.at)} loading={editingId === row.id.replace(/^payment:/, '')} onClick={() => void edit(row)}>Изменить</Button> },
        ]} />
    </Space>
    {editing && <PaymentEditDrawer payment={editing} onClose={() => setEditing(undefined)} onSaved={() => { setEditing(undefined); retry(value => value + 1) }} />}
  </Card>
}

function JournalShiftFilter({ value, disabled, refresh, onChange }: { value: string; disabled: boolean; refresh: number; onChange: (value: string) => void }) {
  const [shifts, setShifts] = useState<Array<{ id: string; openedAt: string; closedAt: string | null; cashier?: { email: string } }>>([])
  const [error, setError] = useState(false)
  const [revision, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    httpClient.get<typeof shifts>(`${API_URL}/payments/shifts`, { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) { setShifts(data); setError(false) } })
      .catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [refresh, revision])
  if (error) return <Button onClick={() => retry(number => number + 1)}>Повторить загрузку смен</Button>
  return <Select aria-label="Смена журнала" value={value} disabled={disabled} onChange={onChange} options={[
    { value: '', label: 'Все смены' }, ...shifts.map(shift => ({ value: shift.id, label: `${cashTime(shift.openedAt)} · ${shift.cashier?.email || 'Кассир'} · ${shift.closedAt ? 'Закрыта' : 'Открыта'}` })),
  ]} />
}
