import { ClubIcon } from '../../components/ClubIcon'
import { Card, Statistic } from 'antd'
import type { ReactNode } from 'react'
import { currency } from './shared'

export function CashMetrics({ items, loading, unavailable, turnover = false }: {
  items: ReadonlyArray<readonly [string, string | undefined, ReactNode?]>
  loading: boolean; unavailable: boolean; turnover?: boolean
}) {
  return <div className={`cash-metrics gap-6${turnover ? ' cash-metrics--turnover' : ''}`}>
    {items.map(([title, value, details]) => <Card className="cash-metric-card" key={title} data-testid="cash-metric-card">
      <Statistic title={<span className="cash-metric-label"><span>{details ?? title}</span><ClubIcon name="payments" width={22} height={22} /></span>} value={unavailable || value === undefined ? '—' : currency(value)} loading={loading} />
    </Card>)}
  </div>
}
