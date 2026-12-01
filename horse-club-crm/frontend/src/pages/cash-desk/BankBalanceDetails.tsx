import { Tooltip } from 'antd'
import type { ReactNode } from 'react'
import { currency, type MonthlyCashActivity } from './shared'

export function BankBalanceDetails({ bank, balance, children }: {
  bank: MonthlyCashActivity['bank']; balance?: string; children: ReactNode
}) {
  return <Tooltip trigger={['hover', 'focus', 'click']} title={<>
    <div>Остаток с прошлых периодов + оборот за текущий месяц</div>
    <div>Остаток на начало месяца {currency(bank.opening)}</div>
    <div>Чистый оборот {currency(bank.net)}</div>
    <div>Передано владельцу −{currency(bank.transfers)}</div>
    {Number(bank.priorExpenses) > 0 && <div>Расходы закрытого периода −{currency(bank.priorExpenses)}</div>}
    {balance !== undefined && <div>Текущий остаток {currency(balance)}</div>}
  </>}>
    <button type="button" className="cash-bank-details" aria-description="Расшифровка остатка">{children}</button>
  </Tooltip>
}
