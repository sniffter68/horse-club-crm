import { useId, useRef, type ReactNode } from 'react'

export function HorseProfileTabs({ activeKey, onChange, items }: { activeKey: string; onChange: (key: string) => void; items: Array<{ key: string; label: string; children: ReactNode; keepMounted?: boolean }> }) {
  const id = useId()
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  return <div className="horse-profile-tabs">
    <div role="tablist" aria-label="Разделы карточки лошади" className="horse-profile-tabbar">
      {items.map((item, index) => <button key={item.key} ref={node => { refs.current[index] = node }}
        type="button" role="tab" id={id + '-' + item.key} aria-controls={id + '-panel-' + item.key}
        aria-selected={item.key === activeKey} tabIndex={item.key === activeKey ? 0 : -1}
        onClick={() => onChange(item.key)} onKeyDown={event => {
          const next = event.key === 'ArrowRight' ? (index + 1) % items.length :
            event.key === 'ArrowLeft' ? (index + items.length - 1) % items.length :
            event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : -1
          if (next < 0) return
          event.preventDefault(); onChange(items[next].key); refs.current[next]?.focus()
        }}>{item.label}</button>)}
    </div>
    {items.map(item => <section key={item.key} id={id + '-panel-' + item.key} role="tabpanel"
      aria-labelledby={id + '-' + item.key} hidden={item.key !== activeKey}>
      {item.key === activeKey || item.keepMounted ? item.children : null}
    </section>)}
  </div>
}
