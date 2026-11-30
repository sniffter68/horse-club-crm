import { expect, it, vi } from 'vitest'
import { notifyApiFailure, subscribeApiFailures } from './apiFeedback'
import { useApiNotificationProvider } from './useApiNotificationProvider'

const { open } = vi.hoisted(() => ({ open: vi.fn() }))
vi.mock('@refinedev/antd', () => ({ useNotificationProvider: () => ({ open, close: vi.fn() }) }))

it('keeps Refine success/local error notifications and avoids a second toast for an API failure', () => {
  const unsubscribe = subscribeApiFailures(vi.fn())
  try {
    notifyApiFailure({ message: 'Тест повторного уведомления Refine', statusCode: 409 })
    const provider = useApiNotificationProvider()
    provider.open({ type: 'error', message: 'Ошибка изменения', description: 'Тест повторного уведомления Refine' })
    expect(open).not.toHaveBeenCalled()
    provider.open({ type: 'success', message: 'Сохранено' })
    provider.open({ type: 'error', message: 'Выберите клиента' })
    expect(open).toHaveBeenCalledTimes(2)
  } finally { unsubscribe() }
})
