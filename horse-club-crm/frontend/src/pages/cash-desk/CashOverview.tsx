import { ClubIcon } from '../../components/ClubIcon'
import { Alert, Button, Card, Drawer, Grid, Space, Spin, Statistic } from 'antd'
import { BankOutlined, CreditCardOutlined, InfoCircleOutlined, MobileOutlined, RightOutlined, WalletOutlined } from '@ant-design/icons'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ResponsiveTable } from '../../components/ResponsiveTable'
import { channelLabel } from '../payments/methods'
import { currency, type CashSummary } from './shared'

type Cashbox = 'main' | 'boarding'
const titles = { main: 'Касса клуба', boarding: 'Касса постоя' } as const
const amount = (value?: string | number | null) => value == null || (typeof value === 'string' && !value.trim()) || !Number.isFinite(Number(value)) ? '—' : currency(value)

export function CashOverview({ summary, loading }: { summary?: CashSummary; loading: boolean }) {
  const [open, setOpen] = useState(false)
  const [params, setParams] = useSearchParams()
  const requested = params.get('cashboxDetail')
  const selected: Cashbox | undefined = requested === 'MAIN' ? 'main' : requested === 'BOARDING' ? 'boarding' : undefined
  const setSelected = (cashbox?: Cashbox) => {
    const next = new URLSearchParams(params)
    if (cashbox) next.set('cashboxDetail', cashbox === 'main' ? 'MAIN' : 'BOARDING')
    else next.delete('cashboxDetail')
    setParams(next, { replace: true })
  }
  const screens = Grid.useBreakpoint()
  const activity = summary?.monthlyActivity
  const balances = activity?.balances?.filter(row => row.method !== 'UNSPECIFIED' || Number(row.total) || Number(row.main) || Number(row.boarding))
  const rows = balances && [
    ...balances.filter(row => row.method === 'CASH' || row.method === 'CARD'),
    { method: 'TERMINAL', total: undefined, main: undefined, boarding: undefined },
    ...balances.filter(row => row.method === 'BANK_ACCOUNT' || row.method === 'UNSPECIFIED'),
  ]
  const cashboxBalance = (cashbox: Cashbox) => cashbox === 'main' ? summary?.cashboxes?.mainBalance : summary?.cashboxes?.boardingBalance
  return <section className="cash-summary-section" aria-label="Остатки и выручка">
    <div className="cash-overview-cards">
      {(['main', 'boarding'] as const).map(cashbox => <Card className="cash-v2-balance-card" key={cashbox}>
        <button type="button" className="cash-v2-balance-button" aria-label={`Расшифровка: ${titles[cashbox]}`} aria-haspopup="dialog" onClick={() => setSelected(cashbox)}>
          <span className="cash-v2-card-heading"><span className="club-icon-label"><ClubIcon name="payments" />{titles[cashbox]}</span><RightOutlined aria-hidden="true" /></span>
          <div className="cash-v2-card-values">
            <Statistic title="Текущий остаток" loading={loading} value={amount(cashboxBalance(cashbox))} />
            <span className="cash-v2-secondary">Выручка за текущий месяц</span>
            <strong className="cash-v2-revenue">{loading ? '…' : amount(activity?.revenue?.[cashbox])}</strong>
          </div>
        </button>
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
    <Drawer open={selected !== undefined} onClose={() => setSelected(undefined)} title={selected ? titles[selected] : 'Касса'}
      width={screens.sm === false ? '100%' : 522} className="cash-v2-detail"
      footer={<Button block type="primary" onClick={() => setSelected(undefined)}>Закрыть</Button>}>
      {selected && <div className="cash-v2-detail-content">
        <p className="cash-v2-secondary">Остатки по способам оплаты</p>
        <div className="cash-v2-detail-hero"><Statistic title="Текущий остаток" loading={loading} value={amount(cashboxBalance(selected))} /></div>
        <h3>Разбивка остатка</h3>
        {loading ? <Spin /> : !balances ? <Alert type="info" message="Разбивка остатков недоступна" /> : <div className="cash-v2-channel-list">
          {([
            ['CASH', WalletOutlined],
            ['CARD', CreditCardOutlined],
            ['BANK_ACCOUNT', BankOutlined],
          ] as const).map(([method, Icon]) => <div className="cash-v2-channel" key={method}>
            <span><Icon />{channelLabel(method)}</span>
            <strong>{amount(balances.find(row => row.method === method)?.[selected])}</strong>
          </div>)}
          {balances.some(row => row.method === 'UNSPECIFIED' && Number.isFinite(Number(row[selected])) && Number(row[selected]) !== 0) && <div className="cash-v2-channel">
            <span><InfoCircleOutlined />Не указан</span>
            <strong>{amount(balances.find(row => row.method === 'UNSPECIFIED')?.[selected])}</strong>
          </div>}
          <div className="cash-v2-channel cash-v2-terminal"><span><MobileOutlined />Банковский терминал</span><small>Учтён в расчётном счёте</small></div>
          <p className="cash-v2-detail-note"><InfoCircleOutlined />Платежи с терминала входят в остаток расчётного счёта.</p>
        </div>}
        <div className="cash-v2-detail-revenue"><span>Выручка за текущий месяц</span><strong>{loading ? '…' : amount(activity?.revenue?.[selected])}</strong></div>
      </div>}
    </Drawer>
  </section>
}
