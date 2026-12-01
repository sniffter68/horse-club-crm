import { useClubSettings } from '../settings/useClubSettings'
import { enabledPaymentMethods, type PaymentSettings } from './methods'

export function usePaymentMethods() {
  const { value, loading, error, retry } = useClubSettings<PaymentSettings>('payment-methods', '')
  return { options: enabledPaymentMethods(value), loading, error, retry }
}
