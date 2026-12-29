import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, App } from 'antd'
import { useOnError } from '@refinedev/core'
import { DateTime } from 'luxon'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { usePermissions } from '../../modulePermissions'
import { useFinancialPeriods } from '../../financialPeriods'
import { isUuid } from '../../uuid'
import { CompleteLessonModal } from '../schedule/LessonPayments'
import type { Lesson, LessonMoney } from '../schedule/types'
import type { OperationalSummary } from '../dashboard/OperationalDashboard'

type DailyAlert = Omit<LessonMoney, 'bookings'> & {
  id: string; startTime: string; endTime: string
  service: { id: string; name: string; title: string }; trainer: { id: string; name: string } | null
  bookings: Array<NonNullable<LessonMoney['bookings']>[number] & { id: string; client: { id: string; name: string; firstName: string; lastName: string }; horse: { id: string; name: string } | null }>
}
type HorseLoad = { horseId: string; horseName: string; maxDailyMinutes: number; usedMinutes: number; remainingMinutes: number; loadPercent: number }
export interface DailyDashboardSummary extends OperationalSummary {
  generatedAt: string
  workDay: { date: string; openAt: string; closeAt: string; timeZone: string }
  alerts: DailyAlert[]
  horseWorkloads: HorseLoad[]
}

export const dashboardTime = (value: string) => DateTime.fromISO(value, { zone: 'Europe/Moscow' }).toFormat('HH:mm')
export function useDashboardDaily() {
  const [data, setData] = useState<DailyDashboardSummary>()
  const [error, setError] = useState<string>()
  const [loading, setLoading] = useState(true)
  const controller = useRef<AbortController | null>(null)
  const { mutate: onError } = useOnError()
  const onErrorRef = useRef(onError)
  useEffect(() => { onErrorRef.current = onError }, [onError])
  const refresh = useCallback((silent = false) => {
    if (silent && controller.current) return
    controller.current?.abort()
    const active = new AbortController()
    controller.current = active
    if (!silent) setLoading(true)
    void httpClient.get<DailyDashboardSummary>(`${API_URL}/dashboard/summary`, { signal: active.signal })
      .then(({ data: value }) => {
        if (!active.signal.aborted) { setData(value); setError(undefined) }
      }).catch((cause: unknown) => {
        if (active.signal.aborted) return
        const failure = toHttpError(cause)
        setError(failure.message)
        if (failure.statusCode === 401) onErrorRef.current(failure)
      }).finally(() => {
        if (controller.current === active) { controller.current = null; setLoading(false) }
      })
  }, [])
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect
    refresh()
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(true) }
    const timer = window.setInterval(onVisible, 15_000)
    window.addEventListener('focus', onVisible)
    document.addEventListener('visibilitychange', onVisible)
    const events = ['cash-desk-paid', 'lesson-created', 'lesson-deleted', 'horse-status-changed', 'horse-assignment-changed']
    const changed = () => refresh()
    events.forEach(event => window.addEventListener(event, changed))
    return () => {
      controller.current?.abort(); controller.current = null
      window.clearInterval(timer)
      window.removeEventListener('focus', onVisible)
      document.removeEventListener('visibilitychange', onVisible)
      events.forEach(event => window.removeEventListener(event, changed))
    }
  }, [refresh])
  return { data, error, loading, refresh }
}

export function useDailyLessonActions(refresh: () => void, available: boolean) {
  const { message } = App.useApp()
  const permissions = usePermissions()
  const financial = useFinancialPeriods()
  const [completing, setCompleting] = useState<Lesson>()
  const [pending, setPending] = useState<string>()
  const [error, setError] = useState<string>()
  const lock = useRef(false)
  const { mutate: onError } = useOnError()
  const update = async (id: string, startTime: string, status: 'COMPLETED' | 'NO_SHOW') => {
    if (!available || lock.current || completing || !permissions.canWrite('SCHEDULE') || financial.isClosed(startTime)) return
    lock.current = true; setPending(id); setError(undefined)
    try {
      if (!isUuid(id)) throw new Error('Некорректный идентификатор занятия. Обновите расписание.')
      if (status === 'COMPLETED') {
        const response = await httpClient.get<Lesson>(`${API_URL}/lessons/${id}`)
        setCompleting(response.data)
      } else {
        await httpClient.patch(`${API_URL}/lessons/${id}/status`, { status })
        void message.success('Неявка зафиксирована')
        refresh()
      }
    } catch (cause) {
      const failure = toHttpError(cause); setError(failure.message)
      if (failure.statusCode === 401) onError(failure)
    } finally { lock.current = false; setPending(undefined) }
  }
  return {
    canWrite: permissions.canWrite('SCHEDULE') && available,
    isClosed: financial.isClosed, pending, busy: Boolean(pending || completing), update,
    feedback: <>{error && <Alert type="error" showIcon message={error} closable onClose={() => setError(undefined)} />}
      {completing && <CompleteLessonModal lesson={completing} onClose={() => setCompleting(undefined)} onSaved={() => { setCompleting(undefined); refresh() }} />}</>,
  }
}
