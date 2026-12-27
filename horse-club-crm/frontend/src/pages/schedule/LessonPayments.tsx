import { usePaymentMethods } from '../payments/usePaymentMethods'
import { paymentMethods, type ReceiptMethod } from '../payments/methods'
import { LessonTrainerField } from './LessonTrainerField'
import { isUuid } from '../../uuid'
import { useRef, useState } from 'react'
import { Alert, App, Button, Descriptions, Form, InputNumber, Modal, Radio, Select, Space, Tag, Typography } from 'antd'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { usePermissions } from '../../modulePermissions'
import type { ClientWithMemberships, Lesson, LessonMoney, MembershipSummary } from './types'
import { lessonBalance, rubles } from './lessonPaymentSummary'
import { isMembershipActive } from '../memberships/activity'
import { dateTime, personName } from '../cards/format'
import { ProfileSection } from '../cards/ProfileDetails'
import { LessonMembershipPayment } from './LessonMembershipPayment'
import { canPayLessonWithMembership } from './membershipSettlement'
import { useFinancialPeriods } from '../../financialPeriods'

export function LessonGroupSummary({ lesson }: { lesson: LessonMoney }) {
  if (lesson.pricePerPerson == null) return null
  return <Typography.Paragraph>{lesson.service?.title || lesson.service?.name || 'Экскурсия'}: {lesson.participantsCount ?? 1} участников × {rubles(lesson.pricePerPerson)} = {rubles(Number(lesson.pricePerPerson) * (lesson.participantsCount ?? 1))}{Number(lesson.cost) !== Number(lesson.pricePerPerson) * (lesson.participantsCount ?? 1) ? ` · Итоговая стоимость: ${rubles(lesson.cost)}` : ''}</Typography.Paragraph>
}

export function LessonGroupBadge({ lesson }: { lesson: LessonMoney }) {
  return lesson.pricePerPerson != null || (lesson.participantsCount ?? 1) > 1 ? <Tag color="blue">👥 {lesson.participantsCount ?? 1} чел.</Tag> : null
}
export function LessonPaymentBadge({ lesson }: { lesson: LessonMoney }) {
  if (lesson.paymentStatus === 'PAID_BY_MEMBERSHIP') return <Tag color="success">Оплачено абонементом</Tag>
  if (!lesson.bookings?.some(b => !b.membership && !b.membershipId)) return null
  const { cost, prepayment, remaining } = lessonBalance(lesson)
  if (!remaining && (cost > 0 || lesson.paymentStatus === 'PAID')) return <Tag color="success">Оплачено</Tag>
  return prepayment > 0 || remaining < cost
    ? <Tag color="warning">Предоплата: {rubles(prepayment)} / Остаток: {rubles(remaining)}</Tag>
    : <Tag>Не оплачено</Tag>
}

export function LessonPriceFields({ price, perPerson = false }: { price?: number | string; perPerson?: boolean }) {
  const form = Form.useFormInstance()
  const modules = usePermissions()
  const cost = Form.useWatch('cost', form) as number | undefined
  const methods = usePaymentMethods()
  const prepayment = Form.useWatch('prepaymentAmount', form) as number | undefined
  const count = Form.useWatch('participantsCount', form) as number | undefined
  const rate = Form.useWatch('pricePerPerson', form) as number | undefined
  const recalculate = (value: number | null) => form.setFieldsValue({ participantsCount: value, cost: value == null ? undefined : Math.round(Number(rate ?? price ?? 0) * value * 100) / 100 })
  const [enabled, setEnabled] = useState(false)
  const canPay = !modules.isEnabled('CASHBOX') || modules.canWrite('CASHBOX')
  return <>
    {perPerson && <>
      <Form.Item name="participantsCount" initialValue={1} label="Количество участников" rules={[{ required: true, message: 'Укажите количество участников' }, { type: 'integer', min: 1, max: 100, message: 'Введите целое число от 1 до 100' }]}>
        <InputNumber min={1} max={100} precision={0} onChange={recalculate} />
      </Form.Item>
      <Space wrap>{[10, 20, 25, 30].map(value => <Button key={value} onClick={() => recalculate(value)}>{value}</Button>)}</Space>
      <Form.Item name="pricePerPerson" initialValue={Number(price ?? 0)} hidden><InputNumber /></Form.Item>
      <Typography.Paragraph aria-live="polite">Цена за 1 участника: {rubles(rate ?? price)} · {rubles(rate ?? price)} × {count ?? 1} участников = {rubles(Number(rate ?? price ?? 0) * (count ?? 1))}</Typography.Paragraph>
    </>}
    <Form.Item name="cost" initialValue={Number(price ?? 0)} label={perPerson ? 'Итоговая стоимость (₽)' : 'Стоимость услуги (₽)'} rules={[{ required: true, message: 'Укажите стоимость' }, { type: 'number', min: 0, max: 9999999999.99, message: 'Укажите неотрицательную стоимость' }]}>
      <InputNumber min={0} max={9999999999.99} precision={2} style={{ width: '100%' }} />
    </Form.Item>
    <Form.Item label="Оплата занятия">
      <Radio.Group aria-label="Оплата занятия" value={enabled ? 'PREPAYMENT' : 'LATER'} onChange={event => {
        const value = event.target.value === 'PREPAYMENT'
        setEnabled(value); form.setFieldsValue({ prepaymentAmount: 0, prepaymentMethod: value ? methods.options[0]?.value : undefined })
      }}>
        <Space direction="vertical"><Radio value="LATER">Оплатить позже (отложенный платёж)</Radio><Radio value="PREPAYMENT" disabled={!canPay}>Внесена предоплата</Radio></Space>
      </Radio.Group>
    </Form.Item>
    {!enabled && <Typography.Paragraph type="secondary">Оплату или абонемент можно привязать в карточке занятия.</Typography.Paragraph>}
    {!canPay && <Typography.Paragraph type="secondary">Для приёма предоплаты нужен полный доступ к кассе.</Typography.Paragraph>}
    {enabled && <>
      <Form.Item name="prepaymentAmount" label="Сумма предоплаты (₽)" rules={[{ required: true, message: 'Укажите сумму' }, { validator: async (_, value) => {
        if (!Number.isFinite(value) || value <= 0 || value > Number(cost ?? price ?? 0)) throw new Error('Предоплата должна быть больше нуля и не превышать стоимость')
      } }]} dependencies={['cost']}>
        <InputNumber min={0.01} max={Number(cost ?? price ?? 0)} precision={2} style={{ width: '100%' }} />
      </Form.Item>
      {methods.error && <Alert showIcon type="error" message={methods.error} action={<Button onClick={methods.retry}>Повторить</Button>} />}
      <Form.Item name="prepaymentMethod" label="Способ предоплаты" rules={[{ required: true, message: 'Выберите способ оплаты' }]}>
        <Radio.Group disabled={methods.loading} options={methods.options} />
      </Form.Item>
      <Typography.Paragraph type="secondary" aria-live="polite">{modules.isEnabled('CASHBOX') ? `Сумма ${rubles(prepayment)} будет сразу внесена в кассу` : 'Предоплата будет сохранена в занятии. Модуль кассы выключен.'}</Typography.Paragraph>
    </>}
  </>
}

export function LessonMembershipReplacement({ booking, serviceId, value, disabled, onChange }: {
  booking: Lesson['bookings'][number]
  serviceId: string
  value?: string
  disabled: boolean
  onChange: (membershipId: string | undefined) => void
}) {
  const [memberships, setMemberships] = useState<MembershipSummary[]>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const clientName = personName(booking.client)

  async function load() {
    if (loading || disabled) return
    setLoading(true)
    setError(undefined)
    try {
      if (!isUuid(booking.client.id)) throw new Error('Некорректный идентификатор клиента')
      const { data } = await httpClient.get<ClientWithMemberships>(`${API_URL}/clients/${booking.client.id}`)
      setMemberships(data.memberships.filter(m => isUuid(m.id) && m.id !== booking.membership?.id
        && m.type === 'fixed_lessons' && m.remainedLessons > 0 && isMembershipActive(m)
        && (!m.serviceId || m.serviceId === serviceId)))
    } catch (cause) { setError(toHttpError(cause).message) }
    finally { setLoading(false) }
  }

  return <Space direction="vertical" style={{ width: '100%' }}>
    <Alert type="warning" showIcon message={`${clientName}: привязанный абонемент недоступен для списания`} />
    {error && <Alert type="error" showIcon message={error} />}
    {!memberships?.length
      ? <Button disabled={disabled} loading={loading} onClick={() => void load()}>{memberships ? 'Обновить список абонементов' : 'Выбрать другой абонемент'}</Button>
      : <Select aria-label={`Абонемент для ${clientName}`} style={{ width: '100%' }} disabled={disabled} allowClear
        value={value} onChange={onChange} placeholder="Выберите абонемент"
        options={memberships.map(m => ({ value: m.id, label: `${m.title || m.pricingPlan?.name || 'Абонемент'} · Осталось: ${m.remainedLessons}` }))} />}
    {memberships?.length === 0 && <Typography.Text type="secondary">У клиента нет действующих абонементов для этой услуги.</Typography.Text>}
  </Space>
}

export function CompleteLessonModal({ lesson, onClose, onSaved }: { lesson: Lesson; onClose: (lesson: Lesson) => void; onSaved: (lesson: Lesson) => void }) {
  const modules = usePermissions()
  const financial = useFinancialPeriods()
  const { message } = App.useApp()
  const [currentLesson, setCurrentLesson] = useState(lesson)
  const [trainerBusy, setTrainerBusy] = useState(false)
  const methods = usePaymentMethods()
  const [method, setMethod] = useState<ReceiptMethod | 'DEBT' | 'MEMBERSHIP'>('DEBT')
  const [membershipBusy, setMembershipBusy] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [replacements, setReplacements] = useState<Record<string, string | undefined>>({})
  const busyRef = useRef(false)
  const { cost, prepayment, remaining } = lessonBalance(currentLesson)
  const oneOff = currentLesson.bookings.some(b => !b.membership)
  const unavailable = currentLesson.status === 'SCHEDULED' && currentLesson.paymentStatus !== 'PAID_BY_MEMBERSHIP' && currentLesson.service.allowMembership && currentLesson.pricePerPerson == null
    ? currentLesson.bookings.filter(b => b.membership && (!isMembershipActive(b.membership)
      || b.membership.type === 'deposit' || b.membership.type === 'boarding'))
    : []
  const canPay = !modules.isEnabled('CASHBOX') || modules.canWrite('CASHBOX')
  const canUseMembership = modules.canWrite('SCHEDULE') && canPayLessonWithMembership(currentLesson) && !financial.isClosed(currentLesson.startTime)
  async function save() {
    if (busyRef.current || trainerBusy || membershipBusy || method === 'MEMBERSHIP' || !modules.canWrite('SCHEDULE')) return
    if (!isUuid(lesson.id)) { setError('Некорректный идентификатор занятия'); return }
    const membershipReplacements = unavailable.flatMap(({ id: bookingId }) => {
      const membershipId = replacements[bookingId]
      return membershipId ? [{ bookingId, membershipId }] : []
    })
    if (membershipReplacements.some(row => !isUuid(row.bookingId) || !isUuid(row.membershipId))) {
      setError('Выберите корректный абонемент для участника')
      return
    }
    busyRef.current = true; setBusy(true); setError(undefined)
    try {
      const { data } = await httpClient.post<Lesson>(`${API_URL}/lessons/${lesson.id}/complete`, {
        payRemaining: oneOff && remaining > 0 && method !== 'DEBT',
        ...(oneOff && remaining > 0 && method !== 'DEBT' ? { paymentMethod: method } : {}),
        ...(membershipReplacements.length ? { membershipReplacements } : {}),
      })
      window.dispatchEvent(new Event('cash-desk-paid'))
      void message.success('Занятие завершено')
      onSaved(data)
    } catch (cause) { setError(toHttpError(cause).message) }
    finally { busyRef.current = false; setBusy(false) }
  }
  return <Modal open className="profile-modal" width={620} title="Занятие состоялось" okText="Завершить занятие" cancelText="Отмена" confirmLoading={busy}
    okButtonProps={{ disabled: trainerBusy || membershipBusy || method === 'MEMBERSHIP' || !modules.canWrite('SCHEDULE') }} cancelButtonProps={{ disabled: busy || trainerBusy || membershipBusy }} closable={!busy && !trainerBusy && !membershipBusy} maskClosable={!busy && !trainerBusy && !membershipBusy} keyboard={!busy && !trainerBusy && !membershipBusy}
    onCancel={() => { if (!busy && !trainerBusy && !membershipBusy) onClose(currentLesson) }} onOk={() => void save()}>
    {error && <Alert type="error" showIcon message={error} />}
    <div className="attendance-confirmation">
    <ProfileSection title="Участники занятия" icon="attendance">
      <Typography.Text strong>{currentLesson.service.title || currentLesson.service.name} · {dateTime(currentLesson.startTime)}</Typography.Text>
      <div className="attendance-confirmation__participants">{currentLesson.bookings.map(booking => <div key={booking.id}><Typography.Text>{personName(booking.client)}</Typography.Text><Tag>{booking.membership ? 'Абонемент' : 'Разовое занятие'}</Tag></div>)}</div>
    </ProfileSection>
    <LessonTrainerField lesson={currentLesson} disabled={busy || membershipBusy} onSaved={setCurrentLesson} onBusyChange={setTrainerBusy} />
    {modules.canWrite('SCHEDULE') && unavailable.map(booking => <LessonMembershipReplacement key={booking.id} booking={booking}
      serviceId={currentLesson.service.id} value={replacements[booking.id]} disabled={busy || trainerBusy}
      onChange={membershipId => setReplacements(previous => ({ ...previous, [booking.id]: membershipId }))} />)}
    <ProfileSection title="Оплата и списание" icon="payments">{oneOff ? <>
      <LessonGroupSummary lesson={lesson} />
      <Descriptions column={1} items={[
        { key: 'cost', label: 'Стоимость', children: rubles(cost) },
        { key: 'prepayment', label: 'Предоплата', children: `${rubles(prepayment)}${prepayment > 0 ? ` · ${paymentMethods.find(option => option.value === lesson.prepaymentMethod)?.label ?? 'Способ не указан'}` : ''}` },
        { key: 'remaining', label: 'Остаток к доплате', children: <strong>{rubles(remaining)}</strong> },
      ]} />
      {remaining > 0 || canUseMembership ? <>
        {methods.error && <Alert showIcon type="error" message={methods.error} action={<Button onClick={methods.retry}>Повторить</Button>} />}
        <Radio.Group aria-label="Доплата за занятие" value={method} disabled={busy || membershipBusy || trainerBusy} onChange={event => setMethod(event.target.value)}>
          <Space direction="vertical">
            {remaining > 0 && methods.options.map(option => <Radio key={option.value} value={option.value} disabled={!canPay}>{option.label}</Radio>)}
            {canUseMembership && <Radio value="MEMBERSHIP">Списать с абонемента</Radio>}
            <Radio value="DEBT">Оставить неоплаченным (долг)</Radio>
          </Space>
        </Radio.Group>
        {method === 'MEMBERSHIP' ? <LessonMembershipPayment lesson={currentLesson} disabled={!canUseMembership || trainerBusy || busy} onBusyChange={setMembershipBusy} onSaved={updated => { setCurrentLesson(updated); setMethod('DEBT') }} />
          : <Typography.Paragraph type="secondary">{!canPay ? 'Для приёма доплаты нужен полный доступ к кассе.' : modules.isEnabled('CASHBOX') ? 'Сумма доплаты будет проведена в кассу клуба' : 'Доплата будет сохранена в занятии. Модуль кассы выключен.'}</Typography.Paragraph>}
      </> : <Tag color="success">Занятие полностью предоплачено</Tag>}
    </> : <Typography.Paragraph>{currentLesson.paymentStatus === 'PAID_BY_MEMBERSHIP' ? 'Занятие оплачено абонементом.' : 'Занятие будет списано с абонемента.'}</Typography.Paragraph>}</ProfileSection>
    </div>
  </Modal>
}
