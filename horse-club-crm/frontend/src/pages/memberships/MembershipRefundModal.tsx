import { useRef, useState } from 'react'
import { useInvalidate } from '@refinedev/core'
import { Alert, App, Button, Descriptions, Form, Input, InputNumber, Modal, Select, Space, Typography } from 'antd'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { usePermissions } from '../../modulePermissions'
import { isUuid } from '../../uuid'
import { money } from '../catalogs/format'
import { useCatalogPermissions } from '../catalogs/permissions'
import type { RelationPayment } from '../catalogs/types'
import { channelOptions, type CashChannel } from '../payments/methods'

type RefundMembership = {
  id: string
  isActive: boolean
  deletedAt?: string | null
  cancelledAt?: string | null
  isShared?: boolean
  type?: string
  title?: string
  serviceTitle?: string | null
  pricingPlan: { name: string } | null
  totalLessons: number
  remainedLessons: number
  remainingUnits?: number | string
  payments: Array<RelationPayment & { archivedAt?: string | null }>
}

type RefundFields = { amount: number; paymentMethod: CashChannel; reason?: string }
const action = 'Возврат и аннулирование'
const maxAmount = 9999999999.99

export function MembershipRefundModal({ membership, onChanged }: { membership: RefundMembership; onChanged?: () => void }) {
  const { canManage } = useCatalogPermissions('memberships')
  const access = usePermissions()
  const { message } = App.useApp()
  const invalidate = useInvalidate()
  const [form] = Form.useForm<RefundFields>()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const pending = useRef(false)
  const cancelButton = useRef<HTMLButtonElement>(null)
  const available = canManage && !access.loading && !access.error && access.canWrite('CASHBOX')
    && membership.isActive && !membership.cancelledAt && !membership.deletedAt && !membership.isShared && isUuid(membership.id)

  if (!available) return null

  const title = membership.serviceTitle || membership.title || membership.pricingPlan?.name || 'Индивидуальный абонемент'
  const paidCents = membership.payments.filter(payment => payment.status === 'PAID' && !payment.archivedAt)
    .reduce((sum, payment) => sum + Math.round(Number(payment.amount) * 100), 0)
  const isDeposit = membership.type === 'deposit'
  const estimate = isDeposit ? Math.min(paidCents / 100, Number(membership.remainingUnits ?? 0))
    : membership.totalLessons > 0 ? Math.round(paidCents * membership.remainedLessons / membership.totalLessons) / 100 : 0

  async function submit(values: RefundFields) {
    if (!available || pending.current) return
    pending.current = true
    setBusy(true)
    setError(undefined)
    try {
      await httpClient.post(`${API_URL}/memberships/${membership.id}/refund-cancel`, {
        ...values, reason: values.reason?.trim() || undefined,
      })
      setOpen(false)
      void message.success('Возврат оформлен. Абонемент аннулирован')
      for (const resource of ['clients', 'memberships', 'lessons', 'schedule', 'bookings', 'payments', 'cash-transactions', 'cashbox-balance', 'dashboard', 'dashboard-stats', 'kpi']) {
        void invalidate({ resource, invalidates: ['all'] }).catch(() => undefined)
      }
      window.dispatchEvent(new Event('cash-desk-paid'))
      window.dispatchEvent(new Event('lesson-deleted'))
      onChanged?.()
    } catch (cause) {
      setError(toHttpError(cause).message)
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  function close() {
    if (!pending.current) setOpen(false)
  }

  return <>
    <Button size="small" danger onClick={() => { setError(undefined); setOpen(true) }}>{action}</Button>
    <Modal title={action} open={open} onCancel={close} centered destroyOnHidden
      closable={!busy} maskClosable={!busy} keyboard={!busy}
      afterOpenChange={visible => { if (visible) cancelButton.current?.focus() }}
      footer={<Space wrap>
        <Button ref={cancelButton} onClick={close} disabled={busy}>Отмена</Button>
        <Button danger type="primary" loading={busy} onClick={() => form.submit()}>Вернуть и аннулировать</Button>
      </Space>}>
      <Space direction="vertical" size="middle" style={{ width: '100%' }}>
        <Descriptions size="small" column={1} items={[
          { key: 'title', label: 'Абонемент', children: title },
          { key: 'total', label: 'Всего занятий', children: membership.totalLessons },
          { key: 'remaining', label: 'Осталось занятий', children: membership.remainedLessons },
          ...(isDeposit ? [{ key: 'deposit', label: 'Остаток депозита', children: money(membership.remainingUnits) }] : []),
          { key: 'paid', label: 'Оплачено', children: money(paidCents / 100) },
        ]} />
        <Typography.Text type="secondary">
          Справочный остаток — {money(estimate)}{isDeposit ? '.' : ' (оплаченная сумма × доля оставшихся занятий).'}
        </Typography.Text>
        <Alert type="warning" showIcon message="Абонемент будет аннулирован, остаток обнулится, а запланированные занятия по нему будут отменены для записанных по нему участников." />
        <Form form={form} layout="vertical" preserve={false} disabled={busy} onFinish={values => void submit(values)} noValidate>
          <Form.Item name="amount" label="Сумма возврата (руб.)" rules={[
            { required: true, message: 'Введите сумму возврата' },
            { type: 'number', min: 0.01, max: maxAmount, message: 'Введите сумму больше нуля в пределах суммы кассовой операции' },
            { validator: (_, value?: number) => value != null && Number(value.toFixed(2)) !== value
              ? Promise.reject(new Error('Укажите сумму с точностью до копеек')) : Promise.resolve() },
          ]}>
            <InputNumber style={{ width: '100%' }} decimalSeparator="," step={0.01} controls={false} />
          </Form.Item>
          <Form.Item name="paymentMethod" label="Способ возврата" rules={[{ required: true, message: 'Выберите способ возврата' }]}>
            <Select options={[...channelOptions]} />
          </Form.Item>
          <Form.Item name="reason" label="Причина / комментарий">
            <Input.TextArea maxLength={300} autoSize={{ minRows: 2, maxRows: 4 }} />
          </Form.Item>
        </Form>
        {error && <Alert role="alert" type="error" showIcon message="Не удалось оформить возврат" description={error} />}
      </Space>
    </Modal>
  </>
}
