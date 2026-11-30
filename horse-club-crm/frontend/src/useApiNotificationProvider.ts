import { useNotificationProvider } from '@refinedev/antd'
import { wasApiFailureNotified } from './apiFeedback'

// HTTP owns API failures; retain Refine's success, undo and local errors.
export function useApiNotificationProvider() {
  const provider = useNotificationProvider()
  return { ...provider, open: (params: Parameters<typeof provider.open>[0]) => {
    if (params.type === 'error' && [params.message, params.description].some(text => typeof text === 'string' && wasApiFailureNotified(text))) return
    provider.open(params)
  } }
}
