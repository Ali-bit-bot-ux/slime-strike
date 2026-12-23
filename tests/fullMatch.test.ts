import { describe, expect, it } from 'vitest'
import { simulateMatch } from '../src/core/simulate'

describe('полный матч ботов', () => {
  it.each([1, 2, 3])('%i на %i доигрывается до конца', (size) => {
    const m = simulateMatch(size, 'normal', 11 + size, { duration: 90 })
    expect(m.lime + m.berry).toBeGreaterThan(0.3)
    expect(m.lime + m.berry).toBeLessThanOrEqual(1)
    expect(m.kills).toBeGreaterThan(0)
    expect(m.slimeShare).toBeGreaterThan(0.01)
  }, 30000)

  it('стороны карты равны: ни одна команда не выигрывает всухую', () => {
    const all = [1, 2, 3, 4, 5, 6].map((seed) => simulateMatch(2, 'normal', seed, { duration: 60 }))
    const gap = all.reduce((n, m) => n + m.lime - m.berry, 0) / all.length
    expect(Math.abs(gap)).toBeLessThan(0.08)
  }, 30000)
})
