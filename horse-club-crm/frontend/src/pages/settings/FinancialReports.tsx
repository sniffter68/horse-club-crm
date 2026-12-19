import { ClubHeading } from '../../components/ClubHeading'
import { useEffect, useState } from 'react'
import { PeriodClosingButton } from '../cash-desk/PeriodClosingModal'
import { Alert, Button, Card, Col, Row, Select, Space, Statistic, Typography } from 'antd'
import { Link, useSearchParams } from 'react-router-dom'
import { financeJournalLink, type FinanceKpi } from './financeLinks'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { ResponsiveTable } from '../../components/ResponsiveTable'
import { cashTime, currency, operationService, periodRange, type CashOperation, type CashSummary } from '../cash-desk/shared'
import { stablePagination } from '../stable/pagination'

export function FinancialReportsPage() {
  const [params, setParams] = useSearchParams()
  const period = ['today', 'yesterday', 'week', 'month'].includes(params.get('period') ?? '') ? params.get('period')! : 'today'
  const page = stablePagination(params.get('page')).page
  const [data, setData] = useState<CashSummary>()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string>()
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    void Promise.resolve().then(async () => {
      if (controller.signal.aborted) return
      setLoading(true); setError(undefined)
      try {
        const response = await httpClient.get<CashSummary>(`${API_URL}/finance/summary`, { signal: controller.signal,
          params: { ...periodRange(period), dateBasis: 'payment', page, pageSize: 20 } })
        if (!controller.signal.aborted) setData(response.data)
      } catch (cause) { if (!controller.signal.aborted) setError(toHttpError(cause).message) }
      finally { if (!controller.signal.aborted) setLoading(false) }
    })
    return () => controller.abort()
  }, [period, page, revision])
  return <Space direction="vertical" size="middle" style={{ width: '100%' }}>
    <Typography.Title level={2}><ClubHeading icon="reports">Финансовые отчёты</ClubHeading></Typography.Title>
    <PeriodClosingButton />
    <Space wrap><Select aria-label="Период отчёта" value={period} onChange={value => setParams({ period: value, page: '1' })}
      options={[{ value: 'today', label: 'Сегодня' }, { value: 'yesterday', label: 'Вчера' }, { value: 'week', label: 'Неделя' }, { value: 'month', label: 'Месяц' }]} />
      <Button disabled={loading} onClick={() => setRevision(value => value + 1)}>Обновить отчёт</Button></Space>
    {error && <Alert role="alert" type="error" showIcon message={error} />}
    <Row gutter={[16, 16]}>{([
      ['income', 'Общие поступления', data?.totalRevenue], ['cash', 'Наличные', data?.totalCash], ['card', 'Карта владельца', data?.totalCard], ['bank', 'Расчётный счёт', data?.totalBankAccount], ['memberships', 'Продажи абонементов', data?.totalMemberships], ['expenses', 'Операционные расходы', data?.totalExpenses],
    ] satisfies Array<[FinanceKpi, string, string | undefined]>).map(([key, title, value]) => <Col key={key} xs={24} md={8}>
      <Link className="crm-card-link block h-full" aria-label={`${title}: открыть журнал`} to={financeJournalLink(key, periodRange(period))}><Card loading={loading}><Statistic title={title} value={error ? '—' : currency(value)} /><Typography.Text type="secondary">Открыть журнал →</Typography.Text></Card></Link>
    </Col>)}</Row>
    <Typography.Text>Расходы закрытых периодов (справочно) <strong>{loading || error ? '—' : currency(data?.priorPeriodExpenses)}</strong></Typography.Text>
    <ResponsiveTable<CashOperation> dataSource={data?.operations ?? []} loading={loading} rowKey="id" columns={[
      { title: 'Дата', key: 'date', render: (_, row) => cashTime(row.paidAt || row.createdAt) },
      { title: 'Услуга', key: 'service', render: (_, row) => operationService(row) },
      { title: 'Сумма', key: 'amount', render: (_, row) => currency(row.amount) },
    ]} pagination={{ current: page, pageSize: 20, total: data?.operationsCount ?? 0, showSizeChanger: false,
      onChange: next => setParams({ period, page: String(next) }) }} />
  </Space>
}

