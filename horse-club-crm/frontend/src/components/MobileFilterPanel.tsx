import { useId, useState, type ReactNode } from 'react'
import { Button } from 'antd'
import { DownOutlined, FilterOutlined } from '@ant-design/icons'

/** On desktop filters remain expanded; on phones they don't displace the records. */
export function MobileFilterPanel({ children, activeCount = 0, label = 'Фильтры' }: {
  children: ReactNode; activeCount?: number; label?: string
}) {
  const [expanded, setExpanded] = useState(false)
  const id = useId()
  return <div className="mobile-filter-panel" data-expanded={expanded}>
    <Button className="mobile-filter-panel__toggle" icon={<FilterOutlined aria-hidden="true" />} aria-label={`${label}${activeCount ? ` · ${activeCount}` : ''}`} aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(value => !value)}>
      <span>{label}{activeCount ? ` · ${activeCount}` : ''}</span><DownOutlined className="mobile-filter-panel__chevron" aria-hidden="true" />
    </Button>
    <div id={id} className="mobile-filter-panel__body">{children}</div>
  </div>
}
