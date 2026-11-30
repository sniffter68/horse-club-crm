import { afterEach, describe, expect, it, vi } from 'vitest'
import { AxiosError, AxiosHeaders, CanceledError } from 'axios'
import type { InternalAxiosRequestConfig } from 'axios'
import { apiErrorMessage, httpClient, toHttpError } from './httpClient'
import { notifyApiFailure, subscribeApiFailures } from './apiFeedback'

const adapter = httpClient.defaults.adapter
afterEach(() => { httpClient.defaults.adapter = adapter; vi.restoreAllMocks(); vi.unstubAllGlobals() })
describe('API feedback', () => {
  it('parses strings, validation arrays and empty/malformed messages', () => {
    expect(apiErrorMessage('Месяц уже закрыт', 409)).toBe('Месяц уже закрыт')
    expect(apiErrorMessage(['Укажите клиента', 'Укажите сумму'], 400)).toBe('Укажите клиента. Укажите сумму')
    expect(apiErrorMessage([], 400)).toBe('Проверьте введённые данные')
    expect(apiErrorMessage(' ', 403)).toBe('Недостаточно прав для выполнения действия')
    expect(apiErrorMessage({ sql: 'secret' }, 404)).toBe('Запись не найдена')
    expect(apiErrorMessage('SQL secret', 500)).toBe('Внутренняя ошибка сервера. Попробуйте позже')
    expect(apiErrorMessage('Network Error', 0)).toBe('Сервер недоступен. Проверьте подключение.')
    for (const status of [400, 401, 403, 404, 409, 429, 500]) expect(apiErrorMessage(undefined, status)).toMatch(/[А-Яа-я]/)
  })
  it('normalizes axios responses and keeps domain codes and details', () => {
    const config = { headers: new AxiosHeaders() } as InternalAxiosRequestConfig
    const failure = new AxiosError('Conflict', 'ERR_BAD_REQUEST', config, undefined, { config, status: 409, statusText: '', headers: {}, data: { message: ['Лошадь занята', 'Выберите время'], code: 'BUSY', details: { id: 'horse' } } })
    expect(toHttpError(failure)).toMatchObject({ message: 'Лошадь занята. Выберите время', statusCode: 409, code: 'BUSY', details: { id: 'horse' } })
    expect(toHttpError(new AxiosError('Network Error'))).toMatchObject({ statusCode: 0, message: 'Сервер недоступен. Проверьте подключение.' })
    expect(toHttpError(new AxiosError('timeout', 'ECONNABORTED')).message).toBe('Время ожидания истекло. Проверьте результат операции перед повтором')
  })
  it('notifies once for an HTTP error even when the caller catches it, then allows a later retry notice', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(10000)
    const notify = vi.fn()
    const unsubscribe = subscribeApiFailures(notify)
    try {
      httpClient.defaults.adapter = async config => { throw new AxiosError('Conflict', 'ERR_BAD_REQUEST', config, undefined, { config, status: 409, statusText: '', headers: {}, data: { message: 'Тест уведомления о закрытии' } }) }
      await expect(httpClient.post('/api/finance/close-period')).rejects.toMatchObject({ statusCode: 409 })
      await expect(httpClient.post('/api/finance/close-period')).rejects.toThrow('Тест уведомления о закрытии')
      expect(notify).toHaveBeenCalledExactlyOnceWith({ message: 'Тест уведомления о закрытии', statusCode: 409 })
      vi.spyOn(Date, 'now').mockReturnValue(13000)
      notifyApiFailure({ message: 'Тест уведомления о закрытии', statusCode: 409 })
      expect(notify).toHaveBeenCalledTimes(2)
    } finally { unsubscribe() }
  })
  it('reports network errors but ignores cancellation and stops delivering after unmount', async () => {
    const notify = vi.fn(), unsubscribe = subscribeApiFailures(notify)
    try {
      httpClient.defaults.adapter = async () => { throw new CanceledError() }
      await expect(httpClient.get('/api/clients')).rejects.toBeInstanceOf(CanceledError)
      expect(notify).not.toHaveBeenCalled()
      httpClient.defaults.adapter = async () => { throw new AxiosError('Network Error') }
      await expect(httpClient.get('/api/clients')).rejects.toMatchObject({ statusCode: 0 })
      expect(notify).toHaveBeenCalledTimes(1)
      unsubscribe()
      notifyApiFailure({ message: 'После закрытия', statusCode: 400 })
      expect(notify).toHaveBeenCalledTimes(1)
    } finally { unsubscribe() }
  })
})
