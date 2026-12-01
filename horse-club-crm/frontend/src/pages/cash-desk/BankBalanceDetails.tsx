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
    {balance !== undefined && <div>Остаток безнала {currency(balance)}</div>}
  </>}>
    <button type="button" className="cash-bank-details" aria-description="Расшифровка безнала">{children}</button>
  </Tooltip>
}
