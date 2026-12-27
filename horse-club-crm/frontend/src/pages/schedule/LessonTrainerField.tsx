import { isAdministrativeRole } from '../../administrativeRole'
import { useFinancialPeriods } from '../../financialPeriods'
import { useEffect, useId, useRef, useState } from 'react'
import { Alert, App, Button, Select, Typography } from 'antd'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { usePermissions } from '../../modulePermissions'
import { useRoleAccess } from '../../access'
import { isUuid } from '../../uuid'
import type { Trainer } from '../catalogs/types'
import { horseServiceDirection } from '../horses/serviceAvailability'
import { trainerServiceWarning } from '../staff/specialization'
import type { Lesson } from './types'
import { isLessonTrainerLocked } from './trainerLock'
import { catalog } from '../catalogs/loadCatalog'
import { trainerInitials } from './scheduleOverview'

export function LessonTrainerField({ lesson, disabled = false, compact = false, card = false, onSaved, onBusyChange }: {
  lesson: Lesson; disabled?: boolean; compact?: boolean; card?: boolean; onSaved: (lesson: Lesson) => void; onBusyChange?: (busy: boolean) => void
}) {
  const financial = useFinancialPeriods()
  const modules = usePermissions()
  const { message } = App.useApp()
  const access = useRoleAccess()
  const id = useId()
  const [trainers, setTrainers] = useState<Trainer[]>([])
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [catalogRevision, setCatalogRevision] = useState(0)
  const pending = useRef(false)
  const locked = isLessonTrainerLocked(lesson)
  const editable = Boolean(lesson.trainer) && modules.canWrite('SCHEDULE') && (isAdministrativeRole(access.role) || access.role === 'MANAGER') && !locked
  useEffect(() => {
    if (!editable) return
    const controller = new AbortController()
    void catalog<Trainer>('trainers', controller.signal)
      .then(data => { if (!controller.signal.aborted) { setTrainers(data); setError(undefined) } })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(toHttpError(cause).message) })
    return () => controller.abort()
  }, [editable, catalogRevision])
  if (!lesson.trainer) return <Typography.Paragraph type="secondary">Тренер не участвует в этой услуге</Typography.Paragraph>
  const trainer = lesson.trainer
  const warning = trainerServiceWarning(trainer, horseServiceDirection(lesson.service))
  async function change(trainerId: string) {
    if (pending.current || disabled || !editable) return
    if (!isUuid(lesson.id) || !isUuid(trainerId)) { setError('Выберите корректного тренера'); return }
    pending.current = true; setBusy(true); onBusyChange?.(true); setError(undefined)
    try {
      const { data } = await httpClient.patch<Lesson>(`${API_URL}/lessons/${lesson.id}/trainer`, { trainerId })
      onSaved(data)
      void message.success('Тренер занятия изменён')
      window.dispatchEvent(new Event('lesson-trainer-changed'))
    } catch (cause) { setError(toHttpError(cause).message) }
    finally { pending.current = false; setBusy(false); onBusyChange?.(false) }
  }
  return <div className={card ? "lesson-trainer-field" : undefined} style={{ width: '100%' }}>
    {card ? <div className="lesson-trainer-identity"><span className="schedule-initials">{trainerInitials(trainer.fullName || trainer.name)}</span><div><strong>{trainer.fullName || trainer.name}</strong><label htmlFor={id}>Тренер</label></div></div> : <label htmlFor={id}>Тренер</label>}
    {editable ? <Select id={id} aria-label="Тренер" showSearch optionFilterProp="label" style={{ width: card ? 96 : '100%' }} labelRender={card ? () => 'Заменить' : undefined}
      value={trainer.id} title={financial.reason(lesson.startTime)} disabled={disabled || busy || financial.isClosed(lesson.startTime)} loading={busy} onChange={value => void change(value)}
      options={[trainer, ...trainers.filter(row => row.id !== trainer.id && row.isActive !== false)]
        .map(trainer => ({ value: trainer.id, label: trainer.fullName || trainer.name }))} />
      : !card ? <Typography.Paragraph>{trainer.fullName || trainer.name}</Typography.Paragraph> : null}
    <Typography.Paragraph type="secondary" role="status">{locked ? 'Тренер зафиксирован после оплаты' : compact ? `Начисление получит: ${trainer.fullName || trainer.name}.` : `Начисление получит: ${trainer.fullName || trainer.name}. Замена сохраняется сразу.`}</Typography.Paragraph>
    {warning && <Alert type="warning" showIcon message={warning} />}
    {error && <Alert type="error" showIcon role="alert" message={error}
      action={!trainers.length && editable ? <Button onClick={() => setCatalogRevision(value => value + 1)}>Повторить загрузку тренеров</Button> : undefined} />}
  </div>
}
