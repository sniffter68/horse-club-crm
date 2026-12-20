import { useEffect, useRef, useState } from 'react'
import { Alert, App, Button, Select, Space, Typography } from 'antd'
import { toHttpError } from '../../httpClient'
import { loadLessonMemberships, payLessonWithMembership } from './membershipSettlement'
import type { Lesson, MembershipSummary } from './types'

export function LessonMembershipPayment({ lesson, disabled, onBusyChange, onSaved }: {
  lesson: Lesson; disabled?: boolean; onBusyChange: (busy: boolean) => void; onSaved: (lesson: Lesson) => void
}) {
  const { message } = App.useApp()
  const [memberships, setMemberships] = useState<MembershipSummary[]>([])
  const [selected, setSelected] = useState<string>()
  const [selectionTime, setSelectionTime] = useState(Date.now)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState<string>()
  const pending = useRef(false)
  useEffect(() => {
    const controller = new AbortController()
    void loadLessonMemberships(lesson, controller.signal).then(({ memberships: rows, now }) => {
      if (controller.signal.aborted) return
      setMemberships(rows)
      setSelected(rows.length === 1 ? rows[0].id : undefined)
      setSelectionTime(now)
    }).catch(cause => {
      if (!controller.signal.aborted) setError(toHttpError(cause).message)
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [lesson, revision])
  const membership = memberships.find(row => row.id === selected)
  const late = +new Date(lesson.startTime) <= selectionTime && membership?.validFrom
    && +new Date(membership.validFrom) > +new Date(lesson.startTime)

  async function pay() {
    if (!selected || pending.current || disabled || loading) return
    pending.current = true; setBusy(true); onBusyChange(true); setError(undefined)
    try {
      const updated = await payLessonWithMembership(lesson.id, selected)
      void message.success('Занятие оплачено абонементом')
      onSaved(updated)
    } catch (cause) { setError(toHttpError(cause).message) }
    finally { pending.current = false; setBusy(false); onBusyChange(false) }
  }

  return <Space direction="vertical" style={{ width: '100%' }}>
    {error && <Alert type="error" showIcon message={error} />}
    <Select aria-label="Абонемент для оплаты" style={{ width: '100%' }} loading={loading}
      disabled={disabled || busy || loading} value={selected} placeholder="Выберите абонемент" onChange={setSelected}
      options={memberships.map(m => ({ value: m.id, label: `${m.title || m.pricingPlan?.name || 'Абонемент'}${m.isShared ? ` · Семейный: ${m.ownerName || 'Общий доступ'}` : ''} · Осталось: ${m.remainedLessons}` }))} />
    {!loading && !memberships.length && <>
      {!error && <Typography.Text type="secondary">У клиента нет активных абонементов с доступными занятиями.</Typography.Text>}
      <Button disabled={disabled || busy} onClick={() => { setError(undefined); setLoading(true); setRevision(value => value + 1) }}>Обновить список абонементов</Button>
    </>}
    {late && <Alert type="info" showIcon message="Отложенная оплата: абонемент оформлен после даты занятия" />}
    <Button type="primary" loading={busy} disabled={!membership || disabled || loading} onClick={() => void pay()}>Списать занятие</Button>
  </Space>
}
