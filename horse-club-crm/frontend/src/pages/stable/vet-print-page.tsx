import { useState } from 'react'
import { useSelect } from '@refinedev/antd'
import { useCustom } from '@refinedev/core'
import { Alert, Button, Form, Radio, Select, Space, Switch, Typography } from 'antd'
import { useRoleAccess } from '../../access'
import { API_URL } from '../../httpClient'
import { zones, type MapStall } from '../stalls/mapTypes'
import { isHorseUuid } from './horseId'
import { VetPrint } from './vet-print'
import { usePrintHorseSelection, type PrintHorseOption } from './vet-print-data'
import { defaultPrintFields, printPresets, type PrintPreset, type StallPrintLayout } from './vet-print-settings'
import { vetPrintTitles, type VetPrintKind } from './vet-record-types'

export function VetPrintPage() {
  const { permissions } = useRoleAccess()
  const [kind, setKind] = useState<VetPrintKind>('stall')
  const [preset, setPreset] = useState<PrintPreset>()
  const [stallLayout, setStallLayout] = useState<StallPrintLayout>('detailed')
  const [fields, setFields] = useState(() => defaultPrintFields('stall'))
  const [horses, setHorses] = useState<PrintHorseOption[]>([])
  const [stallId, setStallId] = useState<string>()
  const [blank, setBlank] = useState(false)
  const [bulkSelection, setBulkSelection] = useState<'all' | 'paused'>()
  const [selectionError, setSelectionError] = useState(false)
  const selection = usePrintHorseSelection()
  const { selectProps } = useSelect({ resource: 'horses', optionLabel: 'name', optionValue: 'id', searchField: 'q',
    pagination: { pageSize: 30 }, queryOptions: { enabled: permissions.healthRead, retry: false } })
  const { query } = useCustom<MapStall[]>({ url: `${API_URL}/stalls/map`, method: 'get', errorNotification: false,
    queryOptions: { enabled: permissions.healthRead && permissions.boardingAccess, retry: false } })
  if (!permissions.healthRead) return <Alert type="info" message="Печать бланков недоступна вашей роли" />
  const stalls = permissions.boardingAccess
    ? query.data?.data?.filter(stall => stall.type !== 'SERVICE' && isHorseUuid(stall.id)) ?? []
    : []
  const stall = kind === 'stall' && permissions.boardingAccess ? stalls.find(item => item.id === stallId) : undefined
  const options = new Map(horses.map(horse => [horse.value, horse]))
  for (const option of selectProps.options ?? []) {
    if (isHorseUuid(option.value)) options.set(option.value, { value: option.value, label: String(option.label) })
  }
  const selectHorses = (selected: PrintHorseOption[]) => {
    setHorses(selected)
    setStallId(undefined)
    setSelectionError(false)
  }
  const selectBatch = async (mode: 'all' | 'paused') => {
    setBulkSelection(mode)
    setSelectionError(false)
    try {
      const [all, paused] = await Promise.all([
        selection.horses.refetch({ throwOnError: true }),
        mode === 'paused' ? selection.paused.refetch({ throwOnError: true }) : undefined,
      ])
      const available = all.data?.data ?? []
      const eligible = paused?.data?.data
      selectHorses(eligible ? available.filter(horse => eligible.has(horse.value)) : available)
    } catch {
      setSelectionError(true)
    } finally {
      setBulkSelection(undefined)
    }
  }
  return <section className="stable-section">
    <div className="vet-print-controls">
      <Typography.Title level={2}>Печать бланков А4</Typography.Title>
      <fieldset><legend>Бланк</legend>
        <Radio.Group name="vet-print-kind" value={kind} onChange={event => {
          const nextKind: VetPrintKind = event.target.value
          setKind(nextKind)
          setPreset(undefined)
          setFields(defaultPrintFields(nextKind))
        }} options={[
          { value: 'stall', label: vetPrintTitles.stall }, { value: 'passport', label: vetPrintTitles.passport },
        ]} />
      </fieldset>
      <fieldset><legend>Быстрые пресеты</legend>
        <Space wrap>
          {(Object.keys(printPresets) as PrintPreset[]).map(key => {
            const option = printPresets[key]
            return <Button key={key} type={preset === key ? 'primary' : 'default'} aria-pressed={preset === key}
              onClick={() => {
                setPreset(key)
                setKind(option.kind)
                setStallLayout('detailed')
                setFields(new Set(option.fields))
              }}>{option.title}</Button>
          })}
          {!preset && <Typography.Text type="secondary" role="status">Пользовательский</Typography.Text>}
        </Space>
      </fieldset>
      <Form layout="vertical">
        {kind === 'stall' && permissions.boardingAccess && <Form.Item label="Денник" htmlFor="vet-print-stall">
          <Select id="vet-print-stall" value={stallId} allowClear showSearch optionFilterProp="label" loading={query.isFetching} disabled={blank || !!bulkSelection}
            placeholder="Выберите денник"
            options={stalls.map(item => ({ value: item.id, label: `${zones[item.zone]} · ${item.number ?? item.name ?? 'Без номера'} · ${item.horse?.name ?? 'Свободен'}` }))}
            onChange={id => {
              setStallId(id)
              const assigned = stalls.find(item => item.id === id)
              setHorses(isHorseUuid(assigned?.horseId) ? [{ value: assigned.horseId, label: assigned.horse?.name ?? assigned.horseId }] : [])
            }} />
          {query.isError && <Alert type="error" message="Не удалось загрузить денники" action={<Button onClick={() => void query.refetch()}>Повторить</Button>} />}
        </Form.Item>}
        <Form.Item label={kind === 'stall' && permissions.boardingAccess ? 'Или выберите лошадь' : 'Лошадь'} htmlFor="vet-print-horse">
          <Select id="vet-print-horse" mode="multiple" value={horses.map(horse => horse.value)} allowClear showSearch
            disabled={blank || !!bulkSelection} filterOption={false} placeholder="Выберите лошадей" maxTagCount={3}
            options={[...options.values()]} loading={selectProps.loading} onSearch={selectProps.onSearch}
            onChange={(ids: string[]) => selectHorses(ids.flatMap(id => options.get(id) ?? []))} />
        </Form.Item>
      </Form>
      <Space wrap>
        <Button loading={bulkSelection === 'all'} disabled={blank || !!bulkSelection} onClick={() => void selectBatch('all')}>Выбрать всех</Button>
        <Button disabled={blank || !!bulkSelection} onClick={() => selectHorses([])}>Снять выбор</Button>
        <Button loading={bulkSelection === 'paused'} disabled={blank || !!bulkSelection}
          onClick={() => void selectBatch('paused')}>Только с активной паузой в работе</Button>
      </Space>
      {selectionError && <Alert type="error" message="Не удалось загрузить список для выбора лошадей" />}
      <div className="vet-print-blank-control"><Switch id="vet-print-blank" checked={blank} onChange={setBlank} aria-label="Пустой бланк" />
        <label htmlFor="vet-print-blank">Пустой бланк</label></div>
    </div>
    <VetPrint kind={kind} horseIds={horses.map(horse => horse.value)} stalls={stalls} stall={stall}
      stallLayout={stallLayout} onStallLayoutChange={layout => { setStallLayout(layout); setPreset(undefined) }}
      blank={blank} selectionPending={!!bulkSelection} stallsLoading={query.isLoading} fields={fields} onFieldsChange={next => {
        setFields(next)
        setPreset(undefined)
      }} />
  </section>
}
