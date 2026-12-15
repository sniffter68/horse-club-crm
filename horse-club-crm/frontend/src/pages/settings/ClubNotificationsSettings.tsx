import { useEffect } from 'react'
import { Alert, Button, Card, Form, Select, Space, Spin, TimePicker, Typography } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { ToggleSettingRow } from '../../components/ToggleSettingRow'
import { useCatalogPermissions } from '../catalogs/permissions'
import { useClubSettings } from './useClubSettings'

const groups = [
  { title: 'Клиенты', events: [
    ['clientBooking', 'Подтверждение записи'],
    ['clientReschedule', 'Перенос записи'],
    ['clientCancellation', 'Отмена записи'],
    ['clientReminder24h', 'Напоминание клиенту за 24 часа'],
    ['clientReminder2h', 'Напоминание клиенту за 2 часа'],
    ['clientCompletion', 'Занятие состоялось'],
  ] },
  { title: 'Тренеры и сотрудники', events: [
    ['trainerNewBooking', 'Новая запись тренеру'],
    ['trainerReschedule', 'Перенос записи тренеру'],
    ['trainerCancellation', 'Отмена записи тренеру'],
    ['trainerCancellationRequest', 'Запрос клиента на отмену тренеру'],
    ['staffShift', 'Назначение или изменение смены'],
    ['staffPayrollAccrued', 'Начисление зарплаты'],
    ['staffPayrollPaid', 'Выплата зарплаты'],
  ] },
  { title: 'Администраторы', events: [
    ['adminLead', 'Новая заявка'],
    ['adminOnlineBooking', 'Новая онлайн-запись'],
    ['adminReschedule', 'Перенос записи администратору'],
    ['adminCancellation', 'Отмена записи администратору'],
    ['adminCancellationRequest', 'Запрос клиента на отмену администратору'],
    ['adminDigest', 'Ежедневная сводка администратору'],
    ['adminVet', 'Ветеринарное напоминание'],
  ] },
] as const

type Event = typeof groups[number]['events'][number][0]
type Rule = { enabled: boolean; channel: 'VK' | 'TELEGRAM' }
interface NotificationSettings {
  eventRules: Record<Event, Rule>
  leadCrmAlert: boolean
  adminDigestTime: string
  vetReminderTime: string
  adminRecipientIds: string[]
}
type NotificationForm = Omit<NotificationSettings, 'adminDigestTime' | 'vetReminderTime'> & { adminDigestTime: Dayjs; vetReminderTime: Dayjs }

const channels = [{ value: 'VK', label: 'VK' }, { value: 'TELEGRAM', label: 'Telegram' }]

function EventSetting({ event, title }: { event: Event; title: string }) {
  const form = Form.useFormInstance<NotificationForm>()
  const enabled = Form.useWatch(['eventRules', event, 'enabled'], { form, preserve: true }) as boolean | undefined
  return <ToggleSettingRow title={title} description={enabled ? 'Уведомление включено' : 'Уведомление выключено'}
    checked={enabled ?? false} onChange={value => form.setFieldValue(['eventRules', event, 'enabled'], value)}>
    <Form.Item name={['eventRules', event, 'channel']} label="Основной канал">
      <Select aria-label={`Основной канал: ${title}`} options={channels} virtual={false} />
    </Form.Item>
    {event === 'adminDigest' && <Form.Item name="adminDigestTime" label="Время отправки" rules={[{ required: true }]}>
      <TimePicker format="HH:mm" needConfirm={false} allowClear={false} />
    </Form.Item>}
    {event === 'adminVet' && <Form.Item name="vetReminderTime" label="Время ветеринарного напоминания" rules={[{ required: true }]}>
      <TimePicker format="HH:mm" needConfirm={false} allowClear={false} />
    </Form.Item>}
  </ToggleSettingRow>
}

export function ClubNotificationsSettings() {
  const { canManage, isLoading } = useCatalogPermissions('schedule')
  const state = useClubSettings<NotificationSettings>('notifications', 'Настройки уведомлений сохранены')
  const recipients = useClubSettings<{ id: string; email: string }[]>('notification-recipients', '')
  const [form] = Form.useForm<NotificationForm>()
  const digest = Form.useWatch(['eventRules', 'adminDigest', 'enabled'], { form, preserve: true })
  const vet = Form.useWatch(['eventRules', 'adminVet', 'enabled'], { form, preserve: true })
  useEffect(() => {
    if (state.value) form.setFieldsValue({ ...state.value, adminDigestTime: dayjs(`2000-01-01T${state.value.adminDigestTime}:00`),
      vetReminderTime: dayjs(`2000-01-01T${state.value.vetReminderTime}:00`) })
  }, [state.value, form])
  return <Space direction="vertical" size="middle" style={{ width: '100%', maxWidth: 760 }}>
    <Typography.Title level={2}>Уведомления клуба</Typography.Title>
    <Typography.Text type="secondary">При отсутствии привязки к основному каналу используется второй привязанный канал. При временной ошибке доставка повторяется в том же канале. Время отправки — московское.</Typography.Text>
    {state.error && <Alert type="error" showIcon message={state.error} action={!state.value && <Button onClick={state.retry}>Повторить</Button>} />}
    {!canManage && !isLoading && <Alert type="info" showIcon message="Доступ только для чтения" />}
    <Spin spinning={state.loading || isLoading}>
      <Form noValidate form={form} layout="vertical" disabled={!canManage || !state.value || state.saving} onFinish={async () => {
        if (!canManage || !state.value) return
        const values = form.getFieldsValue(true) as NotificationForm
        await state.save({ eventRules: values.eventRules, leadCrmAlert: values.leadCrmAlert, adminRecipientIds: values.adminRecipientIds,
          adminDigestTime: values.adminDigestTime?.format('HH:mm') ?? state.value.adminDigestTime,
          vetReminderTime: values.vetReminderTime?.format('HH:mm') ?? state.value.vetReminderTime })
      }} onFinishFailed={({ errorFields }) => form.scrollToField(errorFields[0]?.name ?? [], { focus: true })}>
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          {groups.map(group => <Card title={group.title} key={group.title}>
            {group.events.map(([event, title]) => <EventSetting key={event} event={event} title={title} />)}
            {group.title === 'Администраторы' && <>
              <Form.Item name="leadCrmAlert" valuePropName="checked">
                <ToggleSettingRow title="Оповещение о заявке в CRM" description="Показывать оповещение, когда открыта CRM." />
              </Form.Item>
              <Form.Item name="adminRecipientIds" label="Получатели сводки и ветеринарных напоминаний"
                rules={digest || vet ? [{ required: true, type: 'array', min: 1, message: 'Выберите хотя бы одного администратора' }] : []}>
                <Select mode="multiple" loading={recipients.loading} notFoundContent="Нет администраторов с привязанным каналом"
                  options={recipients.value?.map(user => ({ value: user.id, label: user.email }))} placeholder="Выберите администраторов" />
              </Form.Item>
              {recipients.error && <Alert type="error" showIcon message={recipients.error} action={<Button onClick={recipients.retry}>Повторить</Button>} />}
            </>}
          </Card>)}
          {canManage && <Button aria-label="Сохранить" type="primary" htmlType="submit" loading={state.saving}>Сохранить</Button>}
        </Space>
      </Form>
    </Spin>
  </Space>
}
