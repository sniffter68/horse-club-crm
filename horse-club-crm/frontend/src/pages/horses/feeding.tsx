import { useRef, useState } from 'react'
import { useInvalidate, useOnError } from '@refinedev/core'
import { Alert, App, Button, Form, Input, Space, Typography } from 'antd'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { useCatalogPermissions } from '../catalogs/permissions'
import type { Horse } from '../catalogs/types'
import { feedingMealLabels, feedingNotesLabel, feedingRows, isFeedingAmount, serializeFeedingNotes } from '../stalls/mapTypes'

type FeedingForm = { meals: string[]; notes: string }

export function HorseFeeding({ horse, disabled }: { horse: Horse; disabled: boolean }) {
  const { canManage } = useCatalogPermissions()
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [form] = Form.useForm<FeedingForm>()
  const lock = useRef(false)
  const invalidate = useInvalidate()
  const { mutate: onError } = useOnError()
  const { message } = App.useApp()
  const { rows, rest } = feedingRows(horse.feedingNotes ?? null)
  const meals = rows.slice(0, feedingMealLabels.length)
  const extraNotes = [rest.trim(), rows[3].value.trim()].filter(Boolean).join('\n')
  const cancel = () => { if (!lock.current) { setEditing(false); setError(undefined) } }
  const save = async ({ meals, notes }: FeedingForm) => {
    if (lock.current || disabled || !canManage) return
    const feedingNotes = serializeFeedingNotes(meals, notes)
    if (feedingNotes && feedingNotes.length > 5000) {
      setError('Весь режим кормления должен содержать не более 5000 символов.')
      return
    }
    lock.current = true
    setBusy(true)
    setError(undefined)
    try {
      await httpClient.patch(`${API_URL}/horses/${horse.id}`, { feedingNotes })
      await invalidate({ resource: 'horses', invalidates: ['all'] })
      setEditing(false)
      void message.success('Режим кормления сохранён')
    } catch (cause) {
      const failure = toHttpError(cause)
      setError(failure.message)
      if (failure.statusCode === 401) onError(failure)
    } finally { lock.current = false; setBusy(false) }
  }
  return <section className="horse-feeding" aria-label="Режим кормления">
    <Typography.Title level={5}>Режим кормления</Typography.Title>
    {editing ? <Form form={form} noValidate layout="vertical" disabled={busy || disabled || !canManage} onFinish={save}
      onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); cancel() } }}>
      <div className="horse-feeding-meals">
        {meals.map(({ label, value }, index) => {
          const previous = value.trim()
          return <Form.Item key={label} name={['meals', index]} label={label}
            rules={[{ validator: async (_, input: string | undefined) => {
              const amount = input?.trim()
              if (amount && amount !== previous && !isFeedingAmount(amount))
                throw new Error('Введите неотрицательное число, например 1,5')
            } }]}>
            {previous.includes('\n')
              ? <Input.TextArea aria-label={label} inputMode="decimal" autoSize={{ minRows: 1, maxRows: 4 }} autoFocus={index === 0} />
              : <Input aria-label={label} inputMode="decimal" autoFocus={index === 0} />}
          </Form.Item>
        })}
      </div>
      <Form.Item name="notes" label={feedingNotesLabel}>
        <Input.TextArea aria-label={feedingNotesLabel} autoSize={{ minRows: 2, maxRows: 8 }} maxLength={5000} />
      </Form.Item>
      {error && <Alert type="error" showIcon message="Не удалось сохранить режим кормления" description={error} />}
      <Space wrap className="horse-feeding-actions">
        <Button disabled={busy} type="primary" htmlType="submit" loading={busy} className="quick-boarding-primary">Сохранить кормление</Button>
        <Button disabled={busy} onClick={cancel}>Отмена</Button>
      </Space>
    </Form> : <>
      <dl className="horse-feeding-meals horse-feeding-values">
        {meals.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd className="horse-feeding-notes">{value.trim() || '—'}</dd></div>)}
      </dl>
      {extraNotes && <Typography.Paragraph className="horse-feeding-notes">{extraNotes}</Typography.Paragraph>}
      {!extraNotes && meals.every(({ value }) => !value.trim()) &&
        <Typography.Paragraph type="secondary">Режим кормления пока не указан.</Typography.Paragraph>}
      {canManage && <Button size="small" disabled={disabled} onClick={() => {
        form.setFieldsValue({ meals: meals.map(({ value }) => value.trim()), notes: extraNotes })
        setError(undefined)
        setEditing(true)
      }}>Редактировать кормление</Button>}
    </>}
  </section>
}
