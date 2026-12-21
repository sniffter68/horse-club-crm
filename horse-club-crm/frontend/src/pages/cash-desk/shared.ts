import { DateTime } from 'luxon'
import type { Payment } from '../payments/types'

export const currency = (value: string | number | null | undefined) => new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB' }).format(Number(value ?? 0))
export const cashTime = (value: string) => DateTime.fromISO(value).setZone('Europe/Moscow').setLocale('ru').toFormat('dd LLL HH:mm')
export const expenseCategories = { FEED: 'Сено и корма', BEDDING: 'Опилки', VET_FARRIER: 'Коваль/Ветврач', AMMUNITION: 'Амуниция', MAINTENANCE: 'Хознужды/Ремонт', SALARY: 'Зарплата', OTHER: 'Прочее' }
export interface CashShift { id: string; openedAt: string; startingCash: string }
export interface CashOperation extends Payment {
  cashGiven: string | null; cashChange: string | null; cashierId: string | null
  cashier: { email: string } | null; service: { name: string; title: string } | null; serviceType: string | null; notes: string | null
}
interface MonthlyChannel { opening: string; net: string; transfers: string; priorExpenses?: string }
interface MonthlyCashbox { net: string; operationsCount: number; opening?: string; income?: string; expense?: string; closing?: string }
export interface MonthlyCashActivity {
  main: MonthlyCashbox; boarding: MonthlyCashbox
  cash?: MonthlyChannel; card?: MonthlyChannel; bank: MonthlyChannel
  balances?: { method: string; total: string; main: string; boarding: string }[]
  revenue?: { main: string; boarding: string }
}
export interface CashSummary { distributionCompleted?: boolean; priorPeriodExpenses?: string; totalMemberships?: string; monthlyActivity?: MonthlyCashActivity; cashboxes?: { mainBalance: string; boardingBalance: string }; balanceUnspecified?: string; totalCash: string; totalCard: string; totalBankAccount?: string; totalRevenue: string; totalUnspecified?: string; totalExpensesCash: string; totalExpensesCard: string; totalExpenses: string; balanceCash: string; balanceCard: string; balanceBankAccount?: string; netCash?: string; netCard?: string; netBankAccount?: string; balanceTotal: string; netTotal: string; operationsCount: number; operations: CashOperation[] }
export function periodRange(period: string, from?: string, to?: string) {
  const now = DateTime.now().setZone('Europe/Moscow')
  if (period === 'custom' && from && to) return { from: DateTime.fromISO(from, { zone: 'Europe/Moscow' }).startOf('day').toISO(), to: DateTime.fromISO(to, { zone: 'Europe/Moscow' }).plus({ days: 1 }).startOf('day').toISO() }
  const start = period === 'yesterday' ? now.minus({ days: 1 }).startOf('day') : now.startOf(period === 'week' ? 'week' : period === 'month' ? 'month' : 'day')
  return { from: start.toISO(), to: (period === 'yesterday' ? start.plus({ days: 1 }) : now.plus({ days: 1 }).startOf('day')).toISO() }
}
export function operationService(row: CashOperation) {
  return row.service?.title || row.service?.name || row.booking?.lesson?.service?.title || row.booking?.lesson?.service?.name || row.membership?.pricingPlan?.name || row.serviceType || 'Занятие / услуга'
}
