import { isAdministrativeRole } from '../administrativeRole'
import { useEffect, useState } from 'react'
import { Alert, Button, Space, Spin } from 'antd'
import { Link } from 'react-router-dom'
import { ClubIcon } from './ClubIcon'
import { usePermissions } from '../modulePermissions'
import { getIdentity } from '../authStorage'
import { API_URL, httpClient, toHttpError } from '../httpClient'
import { currency, type MonthlyCashActivity } from '../pages/cash-desk/shared'
import { BankBalanceDetails } from '../pages/cash-desk/BankBalanceDetails'

interface CashboxSummary {
  monthlyActivity?: MonthlyCashActivity
  balanceCash?: string; balanceCard?: string; balanceBankAccount?: string
}

export function CashboxHeaderWidget() {
  const permissions = usePermissions()
  const role = getIdentity()?.role
  const allowed = permissions.canRead('CASHBOX') && (isAdministrativeRole(role) || role === 'MANAGER')
  const [data, setData] = useState<CashboxSummary>()
  const [error, setError] = useState<string>()
  const [revision, retry] = useState(0)
  useEffect(() => {
    if (!allowed) return
    let controller: AbortController | undefined
    let disposed = false
    const refresh = async () => {
      controller?.abort()
      controller = new AbortController()
      const signal = controller.signal
      try {
        const response = await httpClient.get<CashboxSummary>(`${API_URL}/cashbox/summary`, { signal })
        if (!signal.aborted && !disposed) { setData(response.data); setError(undefined) }
      } catch (cause) { if (!signal.aborted && !disposed) setError(toHttpError(cause).message) }
    }
    void refresh()
    const timer = window.setInterval(() => void refresh(), 30_000)
    const changed = () => void refresh()
    window.addEventListener('cash-desk-paid', changed)
    return () => { disposed = true; controller?.abort(); window.clearInterval(timer); window.removeEventListener('cash-desk-paid', changed) }
  }, [allowed, revision])
  if (!allowed) return null
  if (error) return <Alert type="warning" showIcon message="Кассы: данные недоступны" description={error}
    action={<Button size="small" onClick={() => retry(n => n + 1)}>Повторить</Button>} />
  if (!data) return <Spin aria-label="Загрузка показателей кассы" />
  const month = data.monthlyActivity
  return <Space wrap className="cashbox-header-widget" aria-label="Месячный оборот и остатки по каналам">
    {([
      ['MAIN', 'Основная касса', month?.main],
      ['BOARDING', 'Касса постоя', month?.boarding],
    ] as const).map(([type, label, activity]) => <Link key={type} className="cashbox-header-link crm-card-link" to={`/payments?cashboxType=${type}`}>
      <span className="club-icon-label"><ClubIcon name="wallet" />{label} (за месяц)</span>
      {activity ? <><strong>{currency(activity.net)}</strong><span>{activity.operationsCount.toLocaleString('ru-RU')} оп.</span></> : '—'}
    </Link>)}
    <div className="cashbox-header-funds">
      {data.balanceCash !== undefined && <span>Наличные <strong data-testid="header-cash">{currency(data.balanceCash)}</strong></span>}
      {data.balanceCard !== undefined && (month?.card
        ? <BankBalanceDetails bank={month.card} balance={data.balanceCard}>Карта владельца <strong>{currency(data.balanceCard)}</strong></BankBalanceDetails>
        : <span>Карта владельца <strong>{currency(data.balanceCard)}</strong></span>)}
      {data.balanceBankAccount !== undefined && (month
        ? <BankBalanceDetails bank={month.bank} balance={data.balanceBankAccount}>Расчётный счёт <strong data-testid="header-bank">{currency(data.balanceBankAccount)}</strong></BankBalanceDetails>
        : <span>Расчётный счёт <strong>{currency(data.balanceBankAccount)}</strong></span>)}
    </div>
  </Space>
}
