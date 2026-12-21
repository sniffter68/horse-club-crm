import { ClubIcon } from '../../components/ClubIcon'
import { Alert, Button, Card, Drawer, Space, Statistic, Typography } from 'antd'
import { useState } from 'react'
import { ResponsiveTable } from '../../components/ResponsiveTable'
import { channelLabel } from '../payments/methods'
import { currency, type CashSummary } from './shared'

export function CashOverview({ summary, loading }: { summary?: CashSummary; loading: boolean }) {
  const [open, setOpen] = useState(false)
  const activity = summary?.monthlyActivity
  const amount = (value?: string) => value === undefined ? '—' : currency(value)
  const balances = activity?.balances?.filter(row => row.method !== 'UNSPECIFIED' || Number(row.total) || Number(row.main) || Number(row.boarding))
  const rows = balances && [
    ...balances.filter(row => row.method === 'CASH' || row.method === 'CARD'),
    { method: 'TERMINAL', total: undefined, main: undefined, boarding: undefined },
    ...balances.filter(row => row.method === 'BANK_ACCOUNT' || row.method === 'UNSPECIFIED'),
  ]
  return <section className="cash-summary-section" aria-label="Остатки и выручка">
    <div className="cash-overview-cards">
      {([
        ['Касса клуба', balances?.find(row => row.method === 'CASH')?.main, activity?.revenue?.main],
        ['Касса постоя', balances?.find(row => row.method === 'CASH')?.boarding, activity?.revenue?.boarding],
        ['Всего наличных', balances?.find(row => row.method === 'CASH')?.total ?? summary?.balanceCash, undefined],
      ] as const).map(([title, balance, revenue]) => <Card title={<span className="club-icon-label"><ClubIcon name="payments" />{title}</span>} key={title}>
        <Space direction="vertical">
          <Statistic title="Текущий остаток" loading={loading} value={amount(balance)} />
          {revenue !== undefined && <><Typography.Text type="secondary">Выручка за текущий месяц</Typography.Text>
          <Typography.Text strong>{loading ? '…' : amount(revenue)}</Typography.Text></>}
        </Space>
      </Card>)}
    </div>
    <div><Button onClick={() => setOpen(true)}>Общий баланс клуба</Button></div>
    <Drawer open={open} onClose={() => setOpen(false)} title="Общий баланс клуба" width={720}>
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        <Statistic title="Итого по двум кассам" loading={loading} value={amount(summary?.balanceTotal)} />
        <ResponsiveTable rowKey="method" dataSource={rows ?? []} loading={loading} pagination={false}
          locale={{ emptyText: 'Разбивка остатков недоступна' }} columns={[
            { title: 'Канал', dataIndex: 'method', render: (method: string) => method === 'TERMINAL' ? 'Банковский терминал' : channelLabel(method) },
            { title: 'Касса клуба', dataIndex: 'main', render: amount },
            { title: 'Касса постоя', dataIndex: 'boarding', render: amount },
            { title: 'Итого', dataIndex: 'total', render: amount },
          ]} />
        {rows && <Alert type="info" message="Платежи с терминала учтены в остатке расчётного счёта." />}
      </Space>
    </Drawer>
  </section>
}
