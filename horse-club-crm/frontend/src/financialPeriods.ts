import { useEffect, useState } from 'react'
import { DateTime } from 'luxon'
import { API_URL, httpClient } from './httpClient'

type ClosedPeriod = { from: string; to: string }
const businessDate = (date: string) => DateTime.fromISO(date, { zone: 'Europe/Moscow' }).toISODate() ?? ''
export const isFinancialDateClosed = (periods: ClosedPeriod[], date: string) => periods.some(p => p.from <= businessDate(date) && p.to > businessDate(date))
export function useFinancialPeriods() {
  const [periods, setPeriods] = useState<ClosedPeriod[]>([])
  useEffect(() => {
    const controller = new AbortController()
    const load = () => { void httpClient.get<ClosedPeriod[]>(`${API_URL}/finance/closed-periods`, { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted && Array.isArray(data)) setPeriods(data) }).catch(() => undefined) }
    load(); window.addEventListener('cash-desk-paid', load)
    return () => { controller.abort(); window.removeEventListener('cash-desk-paid', load) }
  }, [])
  return { isClosed: (date: string) => isFinancialDateClosed(periods, date),
    reason: (date: string) => isFinancialDateClosed(periods, date)
      ? `Период ${DateTime.fromISO(date, { zone: 'Europe/Moscow' }).setLocale('ru').toFormat('LLLL yyyy')} закрыт. Изменение операций запрещено` : undefined }
}
