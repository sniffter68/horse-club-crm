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
  balanceCash?: string; balanceCard?: string
}

export function CashboxHeaderWidget() {
  const permissions = usePermissions()
  const role = getIdentity()?.role
  const allowed = permissions.canRead('CASHBOX') && (role === 'ADMIN' || role === 'MANAGER')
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
  return <Space wrap className="cashbox-header-widget" aria-label="Месячный оборот и остаток наличных">
    {([
      ['MAIN', 'Основная касса', month?.main],
      ['BOARDING', 'Касса постоя', month?.boarding],
    ] as const).map(([type, label, activity]) => <Link key={type} className="cashbox-header-link crm-card-link" to={`/payments?cashboxType=${type}`}>
      <span className="club-icon-label"><ClubIcon name="wallet" />{label} (за месяц)</span>
      {activity ? <><strong>{currency(activity.net)}</strong><span>{activity.operationsCount.toLocaleString('ru-RU')} оп.</span></> : '—'}
    </Link>)}
    <div className="cashbox-header-funds">
      {data.balanceCash !== undefined && <span>В кассе (нал) <strong data-testid="header-cash">{currency(data.balanceCash)}</strong></span>}
      {month && <BankBalanceDetails bank={month.bank} balance={data.balanceCard}>
        Безнал за месяц <strong data-testid="header-bank">{currency(month.bank.net)}</strong>
      </BankBalanceDetails>}
    </div>
  </Space>
}
