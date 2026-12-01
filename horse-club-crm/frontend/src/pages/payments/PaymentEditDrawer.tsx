import { usePaymentMethods } from './usePaymentMethods'
import { useState } from 'react'
import { Alert, Button, DatePicker, Form, Input, InputNumber, Select } from 'antd'
import { useFinancialPeriods } from '../../financialPeriods'
import dayjs, { type Dayjs } from 'dayjs'
import ruDatePicker from 'antd/es/date-picker/locale/ru_RU'
import { API_URL, httpClient } from '../../httpClient'
import { isUuid } from '../../uuid'
import { StableEntryModal } from '../stable/shared'
import { toLocalInput, toInstant } from '../schedule/time'
import type { Payment, PaymentMethod } from './types'
import { paymentMethods } from './methods'
export function PaymentEditDrawer({ payment, onClose, onSaved }: { payment: Payment; onClose: () => void; onSaved: () => void }) {
  const financial = useFinancialPeriods()
  const [form] = Form.useForm<{ method: PaymentMethod; amount: number; paidAt: Dayjs; description?: string }>()
  const methods = usePaymentMethods()
  const pending = payment.status === 'PENDING'
  const original = paymentMethods.find(option => option.value === payment.method)
  const options = original && !pending && !methods.options.some(option => option.value === payment.method)
    ? [...methods.options, original] : methods.options
  const [initial] = useState(() => ({ method: pending || !original ? undefined : payment.method, amount: Number(payment.amount),
    paidAt: dayjs(toLocalInput(pending ? new Date() : new Date(payment.paidAt || payment.createdAt))), description: payment.description || '' }))
  const target = Form.useWatch('paidAt', form) as Dayjs | undefined
  const reason = (pending ? undefined : financial.reason(payment.paidAt || payment.createdAt)) ?? (target && financial.reason(target.format('YYYY-MM-DD')))
  return <StableEntryModal variant="drawer" title={pending ? "Принять платёж" : "Изменить оплату"} form={form} initialValues={initial} submitDisabled={!!reason} submitLabel={pending ? "Провести платёж" : "Сохранить изменения"}
    resources={['payments', 'clients', 'memberships', 'lessons']} onClose={onClose} onSaved={() => { window.dispatchEvent(new Event('cash-desk-paid')); onSaved() }}
    save={values => {
      if (!isUuid(payment.id)) throw new Error('Некорректный идентификатор оплаты')
      const date = values.paidAt.format('YYYY-MM-DDTHH:mm')
      const paidAt = !pending && date === initial.paidAt.format('YYYY-MM-DDTHH:mm') ? payment.paidAt || payment.createdAt : toInstant(date)
      return httpClient.patch(`${API_URL}/payments/${payment.id}`, { ...values, paidAt, ...(pending ? { status: 'PAID' } : {}) })
    }}>
    {methods.error && <Alert showIcon type="error" message={methods.error} action={<Button onClick={methods.retry}>Повторить</Button>} />}
    {reason && <Alert type="warning" message={reason} />}
    <Form.Item name="method" label="Способ оплаты" rules={[{ required: true, message: 'Выберите способ оплаты' }]}><Select options={options} loading={methods.loading} /></Form.Item>
    <Form.Item name="amount" label="Сумма, ₽" rules={[{ required: true, type: 'number', min: 0.01, max: 9999999999.99, message: 'Укажите положительную сумму' }]}><InputNumber min={0.01} precision={2} style={{ width: '100%' }} /></Form.Item>
    <Form.Item name="paidAt" label="Дата и время оплаты (Москва)" rules={[{ required: true, message: 'Укажите дату оплаты' }]}><DatePicker locale={ruDatePicker} showTime format="DD.MM.YYYY HH:mm" style={{ width: '100%' }} /></Form.Item>
    <Form.Item name="description" label="Комментарий" rules={[{ max: 500 }]}><Input.TextArea autoSize={{ minRows: 3, maxRows: 8 }} maxLength={500} style={{ resize: 'none' }} /></Form.Item>
  </StableEntryModal>
}
