import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { ClubIcon, clubResourceIcon } from './ClubIcon'
import { clubDuotonePaths } from './clubDuotonePaths'

describe('Horse Club approved Duotone icons', () => {
  it('renders all 20 decorative two-layer icons using the original geometry', () => {
    expect(Object.keys(clubDuotonePaths)).toHaveLength(20)
    for (const name of Object.keys(clubDuotonePaths) as Array<keyof typeof clubDuotonePaths>) {
      const markup = renderToStaticMarkup(<ClubIcon name={name} />)
      expect(markup).toContain('aria-hidden="true"')
      expect(markup).toContain('focusable="false"')
      expect(markup.match(/<path /g)).toHaveLength(2)
      expect(markup).toContain(clubDuotonePaths[name][0])
      expect(markup).toContain(clubDuotonePaths[name][1])
    }
  })
  it('keeps existing component aliases, utility icons, and custom CSS class names', () => {
    expect(renderToStaticMarkup(<ClubIcon name="wallet" className="ant-menu-item-icon" />)).toContain('club-icon--duotone ant-menu-item-icon')
    expect(renderToStaticMarkup(<ClubIcon name="clock" />)).not.toContain('club-icon--duotone')
    expect(clubResourceIcon('horse-health-logs')).toBe('veterinary')
    expect(clubResourceIcon('lessons')).toBe('calendar')
    expect(clubResourceIcon('constructor')).toBeUndefined()
    expect(clubResourceIcon('unknown')).toBeUndefined()
  })
})
