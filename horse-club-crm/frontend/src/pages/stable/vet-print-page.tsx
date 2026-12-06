import { useState } from 'react'
import { useSelect } from '@refinedev/antd'
import { useCustom } from '@refinedev/core'
import { Alert, Button, Form, Radio, Select, Typography } from 'antd'
import { useRoleAccess } from '../../access'
import { API_URL } from '../../httpClient'
import { zones, type MapStall } from '../stalls/mapTypes'
import { isHorseUuid } from './horseId'
import { VetPrint } from './vet-print'
import { vetPrintTitles, type VetPrintKind } from './vet-record-types'

export function VetPrintPage() {
  const { permissions } = useRoleAccess()
  const [kind, setKind] = useState<VetPrintKind>('stall')
  const [horseId, setHorseId] = useState<string>()
  const [stallId, setStallId] = useState<string>()
  const { selectProps } = useSelect({ resource: 'horses', optionLabel: 'name', optionValue: 'id', searchField: 'q',
    pagination: { pageSize: 30 }, queryOptions: { enabled: permissions.healthRead, retry: false } })
  const { query } = useCustom<MapStall[]>({ url: `${API_URL}/stalls/map`, method: 'get', errorNotification: false,
    queryOptions: { enabled: kind === 'stall' && permissions.healthRead && permissions.boardingAccess, retry: false } })
  if (!permissions.healthRead) return <Alert type="info" message="Печать бланков недоступна вашей роли" />
  const stalls = query.data?.data?.filter(stall => stall.type !== 'SERVICE' && isHorseUuid(stall.id)) ?? []
  const stall = kind === 'stall' && permissions.boardingAccess ? stalls.find(item => item.id === stallId) : undefined
  const selectedHorse = stall ? stall.horseId : horseId
  return <section className="stable-section">
    <div className="vet-print-controls">
      <Typography.Title level={2}>Печать бланков А4</Typography.Title>
      <fieldset><legend>Бланк</legend>
        <Radio.Group name="vet-print-kind" value={kind} onChange={event => setKind(event.target.value)} options={[
          { value: 'stall', label: vetPrintTitles.stall }, { value: 'passport', label: vetPrintTitles.passport },
        ]} />
      </fieldset>
      <Form layout="vertical">
        {kind === 'stall' && permissions.boardingAccess && <Form.Item label="Денник" htmlFor="vet-print-stall">
          <Select id="vet-print-stall" value={stallId} allowClear showSearch optionFilterProp="label" loading={query.isFetching}
            placeholder="Выберите денник"
            options={stalls.map(item => ({ value: item.id, label: `${zones[item.zone]} · ${item.number ?? item.name ?? 'Без номера'} · ${item.horse?.name ?? 'Свободен'}` }))}
            onChange={id => {
              setStallId(id)
              const assignedHorse = stalls.find(item => item.id === id)?.horseId
              setHorseId(isHorseUuid(assignedHorse) ? assignedHorse : undefined)
            }} />
          {query.isError && <Alert type="error" message="Не удалось загрузить денники" action={<Button onClick={() => void query.refetch()}>Повторить</Button>} />}
        </Form.Item>}
        <Form.Item label={kind === 'stall' && permissions.boardingAccess ? 'Или выберите лошадь' : 'Лошадь'} htmlFor="vet-print-horse">
          <Select id="vet-print-horse" value={stall ? undefined : horseId} allowClear showSearch filterOption={false} placeholder="Выберите лошадь"
            options={selectProps.options} loading={selectProps.loading} onSearch={selectProps.onSearch}
            onChange={id => { setHorseId(typeof id === 'string' && isHorseUuid(id) ? id : undefined); if (id) setStallId(undefined) }} />
        </Form.Item>
      </Form>
    </div>
    <VetPrint key={kind} kind={kind} horseId={selectedHorse} stall={stall} />
  </section>
}
