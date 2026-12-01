import axios from 'axios'
import type { HttpError } from '@refinedev/core'
import { clearSession, getToken } from './authStorage'
import { getApiBaseUrl } from './apiUrl'
import { notifyApiFailure } from './apiFeedback'

export const API_URL = getApiBaseUrl()
export const httpClient = axios.create({ timeout: 15_000, withCredentials: true })
let refreshing: Promise<void> | undefined
export function refreshSession(): Promise<void> {
  return refreshing ??= axios.post(`${API_URL}/auth/refresh`, {}, { timeout: 15_000, withCredentials: true })
    .then(() => undefined).finally(() => { refreshing = undefined })
}
export interface ApiError extends HttpError { code?: string; details?: Record<string, unknown> }
const statusMessages: Record<number, string> = {
  400: 'Проверьте введённые данные', 401: 'Сессия истекла. Войдите снова',
  403: 'Недостаточно прав для выполнения действия', 404: 'Запись не найдена',
  409: 'Данные изменились. Обновите страницу и повторите действие',
  429: 'Слишком много запросов. Попробуйте позже',
}
export function apiErrorMessage(message: unknown, status: number): string {
  if (status === 429) return statusMessages[429]
  if (status >= 500) return 'Внутренняя ошибка сервера. Попробуйте позже'
  if (typeof message === 'string' && message.trim() && !['Bad Request', 'Unauthorized', 'Forbidden', 'Not Found', 'Conflict', 'Too Many Requests', 'Network Error'].includes(message)) return message
  if (Array.isArray(message)) {
    const text = message.filter((item): item is string => typeof item === 'string' && !!item.trim()).join('. ')
    if (text) return text
  }
  return statusMessages[status] ?? (status ? 'Не удалось выполнить запрос' : 'Сервер недоступен. Проверьте подключение.')
}
httpClient.interceptors.request.use((config) => {
  config.headers.delete('Authorization')
  return config
})
export function toHttpError(error: unknown): ApiError {
  if (axios.isAxiosError<unknown>(error)) {
    const body = error.response?.data
    const message = body && typeof body === 'object' && 'message' in body ? body.message : undefined
    const detail = !error.response && ['ECONNABORTED', 'ETIMEDOUT'].includes(error.code ?? '')
      ? 'Время ожидания истекло. Проверьте результат операции перед повтором'
      : apiErrorMessage(message, error.response?.status ?? 0)
    const extra = body && typeof body === 'object' ? body : {}
    return Object.assign(new Error(detail), { statusCode: error.response?.status ?? 0,
      ...('code' in extra && typeof extra.code === 'string' ? { code: extra.code } : {}),
      ...('details' in extra && extra.details && typeof extra.details === 'object' && !Array.isArray(extra.details) ? { details: extra.details as Record<string, unknown> } : {}),
    })
  }
  if (error && typeof error === 'object' && 'statusCode' in error && typeof error.statusCode === 'number') {
    const message = apiErrorMessage('message' in error ? error.message : undefined, error.statusCode)
    return Object.assign(new Error(message), { statusCode: error.statusCode,
      ...('code' in error && typeof error.code === 'string' ? { code: error.code } : {}),
      ...('details' in error && error.details && typeof error.details === 'object' && !Array.isArray(error.details) ? { details: error.details as Record<string, unknown> } : {}),
    })
  }
  return Object.assign(error instanceof Error ? error : new Error('Неизвестная ошибка'), { statusCode: 0 })
}
httpClient.interceptors.response.use((response) => response, async (error: unknown) => {
  if (axios.isCancel(error)) throw error
  let failure = toHttpError(error)
  if (failure.statusCode === 401 && axios.isAxiosError(error) && error.config && getToken()) {
    const config = error.config as typeof error.config & { sessionRetried?: boolean }
    if (!config.sessionRetried) {
      config.sessionRetried = true
      try {
        await refreshSession()
        return httpClient.request(config)
      } catch (refreshError) {
        failure = toHttpError(refreshError)
      }
    }
  }
  if (failure.statusCode === 401 && getToken()) {
    clearSession()
    const { pathname, search, hash } = window.location
    if (pathname !== '/login') {
      const params = new URLSearchParams({ to: pathname + search + hash })
      window.location.replace('/login?' + params.toString())
    }
  } else if (failure.statusCode !== 401) {
    notifyApiFailure(failure)
  }
  throw failure
})
