import { isValidElement, type Key, type ReactNode } from 'react'
import { Card, Grid, List, Table, Typography, type TableProps } from 'antd'
import type { ColumnType } from 'antd/es/table'
import type { PaginationConfig } from 'antd/es/pagination'
import { RowActions } from './RowActions'

type DataIndex = string | number | readonly (string | number)[]

function readValue(record: object, dataIndex?: DataIndex): unknown {
  if (dataIndex === undefined) return undefined
  const path = Array.isArray(dataIndex) ? dataIndex : [dataIndex]
  return path.reduce<unknown>((value, key) => {
    if (value === null || typeof value !== 'object') return undefined
    return (value as Record<string | number, unknown>)[key]
  }, record)
}

function displayValue(value: unknown): ReactNode {
  if (value === null || value === undefined || value === '') return '—'
  if (isValidElement(value) || typeof value === 'string' || typeof value === 'number') return value
  if (typeof value === 'boolean') return value ? 'Да' : 'Нет'
  return String(value)
}

function columnLabel<T extends object>(column: ColumnType<T>): ReactNode {
  if ('label' in column && typeof column.label === 'string') return column.label
  if (typeof column.title !== 'function') return column.title
  return typeof column.key === 'string' || typeof column.key === 'number' ? String(column.key) : ''
}

export function ResponsiveTable<T extends object>({ columns = [], compact = false, ...tableProps }: TableProps<T> & { compact?: boolean }) {
  const screens = Grid.useBreakpoint()
  if (screens.md) {
    // Fit the workspace using proportional column budgets instead of a fixed pixel minimum,
    // so compact tables don't force horizontal scrolling on medium screens.
    const totalWidth = columns.reduce((sum, column) => sum + (typeof column.width === 'number' ? column.width : 150), 0)
    const fitted = compact ? columns.map(column => ({ ...column,
      width: `${(typeof column.width === 'number' ? column.width : 150) / totalWidth * 100}%`,
      ...(column.key === 'actions' && column.render ? { render: (value: unknown, record: T, index: number) => {
        const actions = column.render?.(value, record, index) as ReactNode
        return actions ? <RowActions>{actions}</RowActions> : null
      } } : {}),
    })) : columns
    return <Table<T> {...tableProps} tableLayout="fixed" columns={fitted}
      scroll={compact ? { ...tableProps.scroll, x: undefined } : tableProps.scroll} />
  }

  const pagination: false | PaginationConfig | undefined = tableProps.pagination && typeof tableProps.pagination === 'object'
    ? {
        current: tableProps.pagination.current,
        pageSize: tableProps.pagination.pageSize,
        total: tableProps.pagination.total,
        onChange: (current, pageSize) => {
          if (tableProps.pagination && typeof tableProps.pagination === 'object') {
            tableProps.pagination.onChange?.(current, pageSize)
          }
          // Ant Table normally forwards pagination to its top-level handler.
          // Mobile List must do the same for Refine's server pagination.
          tableProps.onChange?.({ current, pageSize }, {}, {}, {
            action: 'paginate', currentDataSource: [...(tableProps.dataSource ?? [])],
          })
        },
        hideOnSinglePage: tableProps.pagination.hideOnSinglePage ?? tableProps.pagination.total === 0,
        disabled: tableProps.pagination.disabled,
        simple: true,
        showSizeChanger: false,
      }
    : tableProps.pagination
  const emptyText = typeof tableProps.locale?.emptyText === 'function'
    ? tableProps.locale.emptyText()
    : tableProps.locale?.emptyText
  const mobileColumns = columns
    .filter(column => !column.hidden)
    .map(column => column as ColumnType<T>)

  return <List<T>
    className={['responsive-record-list', tableProps.className].filter(Boolean).join(' ')}
    dataSource={tableProps.dataSource ? [...tableProps.dataSource] : []}
    loading={tableProps.loading}
    pagination={pagination}
    locale={{ emptyText: emptyText ?? 'Нет данных' }}
    renderItem={(record, index) => {
      const rowKey = tableProps.rowKey
      const key = typeof rowKey === 'function'
        ? rowKey(record)
        : rowKey !== undefined
          ? readValue(record, rowKey as DataIndex) as Key
          : index
      return <List.Item key={key} className="responsive-record-item">
        <Card size="small">
          {mobileColumns.map((column, columnIndex) => {
            const value = readValue(record, column.dataIndex as DataIndex | undefined)
            const rendered = column.render?.(value, record, index) as ReactNode | undefined
            const cellKey = column.key ?? (Array.isArray(column.dataIndex) ? column.dataIndex.join('.') : column.dataIndex) ?? columnIndex
            const isActions = column.key === 'actions'
            return <div key={String(cellKey)} className={`responsive-record-field${isActions ? ' responsive-record-field--actions' : ''}`}>
              {!isActions && <Typography.Text type="secondary" className="responsive-record-label">{columnLabel(column)}</Typography.Text>}
              <div className="responsive-record-value">{displayValue(rendered ?? value)}</div>
            </div>
          })}
        </Card>
      </List.Item>
    }}
  />
}
