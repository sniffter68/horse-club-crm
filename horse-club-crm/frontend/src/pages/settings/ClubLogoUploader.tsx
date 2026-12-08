import { useRef } from 'react'
import { Alert, Button, Space } from 'antd'
import { clubLogoTypes, type useClubBranding } from './useClubBranding'

export function ClubLogoUploader({ logo }: { logo: ReturnType<typeof useClubBranding> }) {
  const picker = useRef<HTMLInputElement>(null)
  return <Space direction="vertical">
    <Space wrap>
      <input ref={picker} type="file" hidden accept={clubLogoTypes.join(',')} aria-label="Файл логотипа клуба"
        disabled={logo.busy} onChange={event => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void logo.save(file)
        }} />
      <Button disabled={logo.query.isLoading} loading={logo.busy} onClick={() => picker.current?.click()}>
        {logo.url ? 'Заменить логотип' : 'Загрузить логотип'}
      </Button>
      {logo.url && <Button disabled={logo.busy} onClick={() => void logo.save(null)}>Убрать логотип</Button>}
    </Space>
    {logo.error && <Alert type="error" showIcon message={logo.error} />}
  </Space>
}
