import { Card } from 'antd'
import { ResponsiveTable } from '../../components/ResponsiveTable'
import { paymentMethodSettings } from '../payments/methods'
import { currency } from './shared'

export type CashReceiptRow = { cashbox: string; method: string; gross: string; fee: string; net: string }

export function CashReceiptsBreakdown({ rows }: { rows?: CashReceiptRow[] }) {
  if (!rows?.length) return null
  return <Card size="small" title="Приход по способам оплаты">
    <ResponsiveTable<CashReceiptRow> rowKey={row => `${row.cashbox}-${row.method}`} size="small" pagination={false} dataSource={rows}
      columns={[
        { title: 'Касса', dataIndex: 'cashbox', render: value => value === 'BOARDING' ? 'Касса постоя' : 'Касса клуба' },
        { title: 'Способ оплаты', dataIndex: 'method', render: value => paymentMethodSettings.find(option => option.value === value)?.label ?? 'Не указан' },
        { title: 'Оплачено', dataIndex: 'gross', render: currency, align: 'right' },
        { title: 'Комиссия', dataIndex: 'fee', render: currency, align: 'right' },
        { title: 'Зачислено', dataIndex: 'net', render: currency, align: 'right' },
      ]} />
  </Card>
}
