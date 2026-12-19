import type { BaseRecord, DataProvider, GetListParams, GetListResponse, Pagination } from '@refinedev/core'
import simpleRestProvider from '@refinedev/simple-rest'
import { API_URL, httpClient } from './httpClient'

type ListParams = Omit<GetListParams, 'pagination'> & { pagination?: Pagination & { current?: number } }

export const dataProvider = {
  ...simpleRestProvider(API_URL, httpClient),
  getList: async <TData extends BaseRecord = BaseRecord>({ resource, pagination, sorters, filters, meta }: ListParams): Promise<GetListResponse<TData>> => {
    const params = new URLSearchParams()
    const mode = pagination?.mode ?? 'server'

    if (mode === 'off') {
      params.set('_start', '0')
      params.set('_end', '100')
    } else if (mode === 'server') {
      const currentPage = pagination?.currentPage ?? pagination?.current ?? 1
      const pageSize = pagination?.pageSize ?? 10
      if (!Number.isInteger(currentPage) || currentPage < 1 || !Number.isInteger(pageSize) || pageSize < 1) {
        throw new Error('Номер страницы и размер страницы должны быть положительными целыми числами')
      }
      params.set('_start', String((currentPage - 1) * pageSize))
      params.set('_end', String(currentPage * pageSize))
    } else {
      throw new Error('API каталогов поддерживает только серверную пагинацию')
    }

    if (sorters && sorters.length > 1) throw new Error('API поддерживает сортировку по одному полю')
    const sorter = sorters?.[0]
    if (sorter) {
      params.set('_sort', sorter.field)
      params.set('_order', sorter.order.toUpperCase())
    }

    for (const filter of filters ?? []) {
      if (['vet/procedures', 'vet/medications', 'vet-specialists'].includes(resource) && 'field' in filter && filter.field === 'active' && filter.operator === 'eq') {
        params.set('active', String(filter.value))
        continue
      }
      if (resource === 'memberships' && 'field' in filter && ['state', 'payment'].includes(filter.field) && filter.operator === 'eq') {
        if (!filter.value) continue
        const allowed = filter.field === 'state' ? ['all', 'active', 'exhausted', 'expired', 'archived'] : ['paid', 'debt']
        if (!allowed.includes(filter.value)) throw new Error('Недопустимый фильтр абонементов')
        params.set(filter.field, filter.value)
        continue
      }
      if (resource === 'payments' && 'field' in filter && filter.field === 'status' && filter.operator === 'eq') {
        if (!filter.value) continue
        if (!['PENDING', 'PAID', 'REFUNDED', 'CANCELLED'].includes(filter.value)) throw new Error('Недопустимый статус оплаты')
        params.set('status', filter.value)
        continue
      }
      if (resource === 'payments' && 'field' in filter && filter.field === 'cashboxType' && filter.operator === 'eq') {
        if (!filter.value) continue
        if (!['MAIN', 'BOARDING'].includes(filter.value)) throw new Error('Недопустимый тип кассы')
        params.set('cashboxType', filter.value)
        continue
      }
      if ('field' in filter && filter.operator === 'eq'
        && ((['clients', 'memberships'].includes(resource) && ['includeArchived', 'archivedOnly'].includes(filter.field))
          || (resource === 'horses' && filter.field === 'includeArchived'))) {
        if (filter.value == null || filter.value === '') continue
        if (!['true', 'false', true, false].includes(filter.value)) throw new Error('Недопустимый фильтр архива')
        params.set(filter.field, String(filter.value))
        continue
      }
      if (resource === 'clients' && 'field' in filter && filter.field === 'clientType' && filter.operator === 'eq') {
        if (filter.value == null || filter.value === '') continue
        if (!['REGULAR', 'ONE_TIME'].includes(filter.value)) throw new Error('Недопустимый тип клиента')
        params.set('clientType', filter.value)
        continue
      }
      if (!('field' in filter) || filter.field !== 'q' || !['eq', 'contains'].includes(filter.operator) || typeof filter.value !== 'string') {
        throw new Error('API каталогов поддерживает только текстовый фильтр q')
      }
      params.set('q', filter.value)
    }

    const { data, headers } = await httpClient.get<TData[]>(`${API_URL}/${resource}?${params}`, { headers: meta?.headers })
    const totalHeader: unknown = headers['x-total-count']
    const total = typeof totalHeader === 'string' && totalHeader.trim() !== '' ? Number(totalHeader) : NaN
    if (!Array.isArray(data) || !Number.isSafeInteger(total) || total < 0) {
      throw new Error('Некорректный ответ API: ожидаются массив данных и заголовок x-total-count')
    }
    return { data, total }
  },
} satisfies DataProvider
