import { SearchHighlight } from './LiveSearch'
import { useEffect, useRef, useState } from 'react'
import { useInvalidate } from '@refinedev/core'
import { Alert, Button, Select, Space, Tag, type SelectProps } from 'antd'
import type { RefSelectProps } from 'antd/es/select'
import { API_URL, httpClient, toHttpError } from '../httpClient'
import { isUuid } from '../uuid'
import { usePermissions } from '../modulePermissions'
import { getIdentity } from '../authStorage'
import { useCatalogPermissions } from '../pages/catalogs/permissions'
import { QuickCreateClientModal, type CreatedClient } from '../pages/clients/QuickCreateClientModal'

export function OneTimeBadge() { return <Tag className="crm-tag crm-tag--warning">Разовый</Tag> }
type Props = Omit<SelectProps<string>, 'options' | 'onChange'> & {
  onChange?: (value: string | undefined) => void
  onCreated?: (client: CreatedClient) => void
  excludedIds?: string[]
  bookingForTrainer?: boolean
  selectedClientName?: string
}
export function ClientSelectWithCreate({ value, onChange, onCreated, excludedIds = [], bookingForTrainer = false, selectedClientName, disabled, ...props }: Props) {
  const { canManage } = useCatalogPermissions()
  const modules = usePermissions()
  const canQuickCreate = canManage || bookingForTrainer && getIdentity()?.role === 'TRAINER' && modules.canWrite('SCHEDULE')
  const invalidate = useInvalidate()
  const select = useRef<RefSelectProps>(null)
  const [rows, setRows] = useState<CreatedClient[]>([])
  const [resultSearch, setResultSearch] = useState('')
  const [cache, setCache] = useState(new Map<string, CreatedClient>())
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(false)
  const [creating, setCreating] = useState<'REGULAR' | 'ONE_TIME'>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const [revision, retry] = useState(0)
  const [composing, setComposing] = useState(false)
  useEffect(() => {
    if (composing) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      setLoading(true); setError(undefined)
      void httpClient.get<CreatedClient[]>(`${API_URL}/clients`, { params: { q: search, _start: 0, _end: 8 }, signal: controller.signal })
        .then(({ data }) => {
          if (controller.signal.aborted) return
          setCache(current => new Map([...current, ...data.map(row => [row.id, row] as const)])); setRows(data); setResultSearch(search)
        }).catch(cause => { if (!controller.signal.aborted) { setRows([]); setError(toHttpError(cause).message) } })
        .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    }, search ? 300 : 0)
    return () => { clearTimeout(timer); controller.abort() }
  }, [search, revision, composing])
  useEffect(() => {
    if (!value || cache.has(value) || selectedClientName?.trim() || !isUuid(value)) return
    const controller = new AbortController()
    void httpClient.get<CreatedClient | { data: CreatedClient }>(`${API_URL}/clients/${value}`, { signal: controller.signal }).then(({ data }) => {
      const client = 'data' in data ? data.data : data
      if (!controller.signal.aborted && client.id === value) setCache(current => new Map(current).set(client.id, client))
    }).catch(cause => { if (!controller.signal.aborted) setError(toHttpError(cause).message) })
    return () => controller.abort()
  }, [value, cache, selectedClientName, revision])
  const choices = new Map((resultSearch === search ? rows : []).map(row => [row.id, row]))
  // Keep the selected option outside the search-result limit, including while loading.
  const selectedClient = value ? cache.get(value) : undefined
  const options = [...choices.values()].slice(0, 8).map(row => ({ value: row.id, disabled: row.id !== value && excludedIds.includes(row.id),
    label: <Space wrap><SearchHighlight text={row.name} query={search} /> · <SearchHighlight text={row.phone || 'без телефона'} query={search} />{row.clientType === 'ONE_TIME' && <OneTimeBadge />}</Space> }))
  if (value && !options.some(option => option.value === value)) options.push({
    value, disabled: false, label: <Space>{selectedClient?.name?.trim() || selectedClientName?.trim() || 'Клиент (загрузка...)'}</Space>,
  })
  const restoreFocus = () => { setCreating(undefined); requestAnimationFrame(() => select.current?.focus()) }
  return <div onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)}>
    <Select<string> {...props} ref={select} value={value} disabled={disabled} showSearch allowClear filterOption={false}
      aria-label={props['aria-label'] ?? 'Клиент'} placeholder={props.placeholder ?? 'Имя или телефон'}
      open={!creating && open} onOpenChange={setOpen} searchValue={search} onSearch={query => { setLoading(true); setSearch(query) }} onClear={() => setSearch('')}
      onInputKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
      loading={loading} onChange={id => { setSearch(''); onChange?.(id) }}
      options={options}
      notFoundContent={loading ? 'Загрузка…' : 'Клиенты не найдены'}
      popupRender={menu => <>{menu}{error && <Alert role="alert" type="error" message={error} action={<Button onClick={() => retry(n => n + 1)}>Повторить</Button>} />}
        {search && <Button type="link" onClick={() => { setSearch(''); select.current?.focus() }}>Очистить поиск</Button>}
        {canQuickCreate && !disabled && <Space direction="vertical" style={{ padding: 8, width: '100%' }}>
          <Button block onClick={() => { setOpen(false); setCreating('REGULAR') }}>+ Постоянный клиент</Button>
          <Button block onClick={() => { setOpen(false); setCreating('ONE_TIME') }}>⚡ Разовый гость</Button>
        </Space>}
      </>} />
    {creating && <QuickCreateClientModal initialQuery={search} isOneTime={creating === 'ONE_TIME'} onCancel={restoreFocus} onCreated={client => {
      setCache(current => new Map(current).set(client.id, client)); setRows(current => [...current.filter(row => row.id !== client.id), client]); setSearch('')
      onChange?.(client.id); onCreated?.(client)
      void invalidate({ resource: 'clients', invalidates: ['list', 'many'] }); restoreFocus()
    }} />}
  </div>
}
