import { useEffect } from 'react'
import { Alert, Button, Card, Form, InputNumber, Spin } from 'antd'
import { ToggleSettingRow } from '../../components/ToggleSettingRow'
import { usePermissions } from '../../modulePermissions'
import { paymentMethodSettings, type PaymentSettings } from '../payments/methods'
import { useClubSettings } from './useClubSettings'

type SettingsForm = Omit<PaymentSettings, 'terminalAcquiringPercent'> & { terminalAcquiringPercent: number }

export function ClubPaymentSettings() {
  const permissions = usePermissions()
  const writable = permissions.canWrite('CASHBOX')
  const state = useClubSettings<PaymentSettings>('payment-methods', 'Способы оплаты сохранены')
  const [form] = Form.useForm<SettingsForm>()
  const values = Form.useWatch([], { form, preserve: true }) as SettingsForm | undefined
  const enabledCount = paymentMethodSettings.filter(({ setting }) => values?.[setting]).length

  useEffect(() => {
    if (state.value) form.setFieldsValue({ ...state.value, terminalAcquiringPercent: Number(state.value.terminalAcquiringPercent) })
  }, [form, state.value])

  return <Card title="Способы оплаты и эквайринг" style={{ maxWidth: 760 }}>
    {state.error && <Alert showIcon type="error" message={state.error}
      action={!state.value && <Button onClick={state.retry}>Повторить</Button>} />}
    {!writable && !permissions.loading && <Alert showIcon type="info" message="Доступ только для чтения" />}
    <Spin spinning={state.loading || permissions.loading}>
      <Form form={form} layout="vertical" disabled={!writable || !state.value || state.saving} onFinish={() => {
        const payload = form.getFieldsValue(true)
        if (writable && paymentMethodSettings.some(({ setting }) => payload[setting])) void state.save({ ...payload, terminalAcquiringPercent: payload.terminalAcquiringPercent ?? Number(state.value?.terminalAcquiringPercent ?? 0) })
      }}>
        {paymentMethodSettings.map(({ setting, label, description }) => <ToggleSettingRow key={setting} title={label} description={description}
          checked={Boolean(values?.[setting])} disabled={!writable || !state.value || state.saving || (enabledCount === 1 && !!values?.[setting])}
          onChange={checked => form.setFieldValue(setting, checked)}>
          {setting === 'enableTerminal' && values?.enableTerminal && <Form.Item name="terminalAcquiringPercent"
            label="Процент эквайринга банка, %" rules={[{ required: true, type: 'number', min: 0, max: 100 }]}>
            <InputNumber min={0} max={100} step={0.01} precision={2} decimalSeparator="," />
          </Form.Item>}
        </ToggleSettingRow>)}
        {writable && <Button type="primary" htmlType="submit" loading={state.saving} disabled={!enabledCount} style={{ marginTop: 16 }}>Сохранить</Button>}
      </Form>
    </Spin>
  </Card>
}
