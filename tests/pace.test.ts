import { describe, expect, it } from 'vitest'
import { Pacer, REST_AFTER, isRealTouch, paceOf } from '../src/app/pace'
import type { Pace, Scene } from '../src/app/pace'

const scene = (patch: Partial<Scene>): Scene => ({ fighting: false, frozen: false, away: false, idleMs: 0, ...patch })

/** Сколько кадров нарисуется за две секунды на экране с такой частотой. */
const drawn = (hz: number, pace: Pace): number => {
  const pacer = new Pacer()
  return Array.from({ length: hz * 2 }, (_, i) => pacer.due(1000 + (i * 1000) / hz, pace)).filter(Boolean).length
}

describe('как часто рисовать', () => {
  it('бой идёт на полной скорости, даже если мышь не трогают', () => {
    expect(paceOf(scene({ fighting: true, idleMs: REST_AFTER * 10 }))).toBe('full')
    expect(paceOf(scene({ fighting: true, away: true }))).toBe('full')
  })

  it('на паузе картинка стоит', () => {
    expect(paceOf(scene({ fighting: true, frozen: true }))).toBe('still')
  })

  it('меню живёт, пока с ним работают, и замирает, когда о нём забыли', () => {
    expect(paceOf(scene({ idleMs: REST_AFTER - 1 }))).toBe('calm')
    expect(paceOf(scene({ idleMs: REST_AFTER }))).toBe('still')
    expect(paceOf(scene({ away: true }))).toBe('still')
  })
})

describe('пропуск кадров', () => {
  it.each([60, 75, 144])('в бою на %i Гц не теряется ни одного кадра', (hz) => {
    expect(drawn(hz, 'full')).toBe(hz * 2)
  })

  it.each([60, 75, 144])('меню на %i Гц рисуется не чаще 30 с небольшим раз в секунду', (hz) => {
    const perSecond = drawn(hz, 'calm') / 2
    expect(perSecond).toBeGreaterThanOrEqual(24)
    expect(perSecond).toBeLessThanOrEqual(38)
  })

  it('стоящая картинка обновляется раз в секунду', () => {
    expect(drawn(60, 'still')).toBeLessThanOrEqual(3)
  })

  it('смена темпа и изменение окна видны сразу', () => {
    const pacer = new Pacer()
    expect(pacer.due(1000, 'still')).toBe(true)
    expect(pacer.due(1017, 'still')).toBe(false)
    pacer.wake()
    expect(pacer.due(1033, 'still')).toBe(true)
    expect(pacer.due(1050, 'calm')).toBe(true)
    expect(pacer.due(1067, 'full')).toBe(true)
  })
})

describe('кто трогает мышь', () => {
  it('движение без сдвига шлёт сам браузер, остальное — человек', () => {
    expect(isRealTouch({ type: 'pointermove', movementX: 0, movementY: 0 })).toBe(false)
    expect(isRealTouch({ type: 'pointermove', movementX: 0, movementY: -2 })).toBe(true)
    expect(isRealTouch({ type: 'keydown' })).toBe(true)
  })
})
