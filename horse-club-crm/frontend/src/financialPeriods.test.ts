import { describe, expect, it } from 'vitest'
import { isFinancialDateClosed } from './financialPeriods'

describe('financial period dates', () => {
  it('uses inclusive start and exclusive end for month and day closures', () => {
    const periods = [{ from: '2026-11-01', to: '2026-12-01' }, { from: '2026-12-05', to: '2026-12-06' }]
    for (const date of ['2026-11-01', '2026-11-30', '2026-12-05']) expect(isFinancialDateClosed(periods, date)).toBe(true)
    for (const date of ['2026-10-31', '2026-12-01', '2026-12-06']) expect(isFinancialDateClosed(periods, date)).toBe(false)
    expect(isFinancialDateClosed(periods, '2026-10-31T21:00:00Z')).toBe(true)
    expect(isFinancialDateClosed(periods, '2026-11-30T21:00:00Z')).toBe(false)
  })
})
