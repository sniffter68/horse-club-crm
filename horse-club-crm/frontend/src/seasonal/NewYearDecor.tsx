import tree from '../assets/seasonal/new-year-tree.svg'
import treePreview from '../assets/seasonal/new-year-tree-preview.svg'
import garland from '../assets/seasonal/new-year-garland.svg'
import banner from '../assets/seasonal/new-year-banner.svg'
import './new-year.css'

export function NewYearGarland() {
  return <div className="new-year-garland" aria-hidden="true"><img src={garland} alt="" draggable={false} /></div>
}

export function NewYearBadge() {
  return <span className="new-year-badge"><span aria-hidden="true">✦</span> Новогодняя тема</span>
}

export function NewYearGreeting({ compact = false }: { compact?: boolean }) {
  return <div className={`new-year-greeting${compact ? ' new-year-greeting--compact' : ''}`}>
    <img src={banner} alt="" aria-hidden="true" draggable={false} />
    <div><span aria-hidden="true">✦</span><strong>С Новым 2027 годом!</strong><small>Новых побед, здоровья и счастливых моментов в седле.</small></div>
  </div>
}

export function NewYearSidebar() {
  return <div className="new-year-sidebar-space" aria-hidden="true">
    <div className="new-year-sidebar-art"><img src={tree} alt="" draggable={false} /><p>С Новым годом!<strong>2027</strong><small>Счастья и новых побед</small></p></div>
  </div>
}

export function NewYearPreview() {
  return <div className="new-year-preview" aria-hidden="true">
    <div className="new-year-preview-side"><i /><span /><span /><span /><img src={treePreview} alt="" /></div>
    <div className="new-year-preview-body"><div className="new-year-preview-garland" /><div className="new-year-preview-banner">✦ Новый год 2027</div><div className="new-year-preview-title" /><div className="new-year-preview-cards"><i /><i /><i /><i /></div><div className="new-year-preview-row"><span /><span /><span /></div></div>
  </div>
}
