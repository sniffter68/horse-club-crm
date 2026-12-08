import { Alert, Button, Card, Image, Space, Spin, Typography } from 'antd'
import { ClubLogoUploader } from './ClubLogoUploader'
import { useClubBranding } from './useClubBranding'

export function ClubBrandingSettings() {
  const logo = useClubBranding({ manage: true })
  return <Card title="Логотип клуба" style={{ maxWidth: 760 }}>
    <Spin spinning={logo.query.isLoading}>
      <Space direction="vertical">
        {logo.query.isError && <Alert type="error" showIcon message="Не удалось загрузить логотип клуба"
          action={<Button onClick={() => void logo.query.refetch()}>Повторить</Button>} />}
        {logo.url ? <Image src={logo.url} alt="Текущий логотип клуба" width={160} height={160}
          preview={false} style={{ maxWidth: '100%', objectFit: 'contain' }} />
          : logo.query.isSuccess && <Typography.Text type="secondary">Логотип ещё не загружен</Typography.Text>}
        <ClubLogoUploader logo={logo} />
        <Typography.Text type="secondary">JPG, PNG или WebP, до 5 МБ. Логотип используется в табличках на денники.</Typography.Text>
      </Space>
    </Spin>
  </Card>
}
