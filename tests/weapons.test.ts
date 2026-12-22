import { describe, expect, it } from 'vitest'
import { angleBetween } from './math'
import type { WeaponContext, WeaponInput, WeaponState } from '../src/core/weapons'
import {
  WEAPONS,
  createWeaponState,
  currentSpread,
  damageAt,
  pelletDir,
  spreadBounds,
  stepWeapon,
} from '../src/core/weapons'
import { vec } from '../src/core/vec'

const DT = 1 / 60
const CTX: WeaponContext = { canFire: true, refill: false, speed: 0, airborne: false }
const hold = (select: 0 | 1 | 2, over: Partial<WeaponInput> = {}): WeaponInput => ({ fire: false, reload: false, select, ...over })

const simulate = (s0: WeaponState, inp: WeaponInput, seconds: number, ctx = CTX, dt = DT) => {
  let s = s0
  let shots = 0
  const events: string[] = []
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    const r = stepWeapon(s, inp, ctx, dt)
    s = r.state
    if (r.fired) shots++
    events.push(...r.events)
  }
  return { s, shots, events }
}

describe('оружие', () => {
  it('автомат держит темп 10 выстрелов в секунду при любом FPS', () => {
    for (const dt of [1 / 60, 1 / 75, 1 / 144]) {
      const { shots } = simulate(createWeaponState(0), hold(0, { fire: true }), 2, CTX, dt)
      expect(shots).toBeGreaterThanOrEqual(19)
      expect(shots).toBeLessThanOrEqual(21)
    }
  })

  it('сам перезаряжается, когда магазин пуст, и тратит запас', () => {
    const r = simulate(createWeaponState(0), hold(0, { fire: true }), 3.2)
    expect(r.shots).toBe(30)
    expect(r.events).toContain('reload')
    const after = simulate(r.s, hold(0), 2)
    expect(after.s.mag[0]).toBe(30)
    expect(after.s.reserve[0]).toBe(60)
  })

  it('перезаряжается по R и не стреляет в это время', () => {
    const used = simulate(createWeaponState(1), hold(1, { fire: true }), 0.1)
    const start = stepWeapon(used.s, hold(1, { reload: true }), CTX, DT)
    expect(start.events).toContain('reload')
    const mid = simulate(start.state, hold(1, { fire: true }), 1)
    expect(mid.shots).toBe(0)
  })

  it('без патронов щёлкает вхолостую', () => {
    const empty: WeaponState = { ...createWeaponState(2), mag: [30, 6, 0], reserve: [90, 24, 0] }
    const r = simulate(empty, hold(2, { fire: true }), 0.5)
    expect(r.shots).toBe(0)
    expect(r.events).toContain('dry')
  })

  it('пополняется в слизи примерно за 2,4 секунды', () => {
    const empty: WeaponState = { ...createWeaponState(0), mag: [0, 0, 0], reserve: [0, 0, 0] }
    const half = simulate(empty, hold(0), 1.2, { ...CTX, refill: true, canFire: false })
    expect(half.s.mag[0]).toBeGreaterThan(13)
    expect(half.s.mag[0]).toBeLessThan(17)
    const full = simulate(empty, hold(0), 2.5, { ...CTX, refill: true, canFire: false })
    expect(full.s.mag).toEqual([30, 6, 5])
    expect(full.s.reserve).toEqual([90, 24, 15])
  })

  it('не стреляет, пока меняется оружие, и не обходит задержку сменой', () => {
    const shot = simulate(createWeaponState(2), hold(2, { fire: true }), 0.05)
    expect(shot.shots).toBe(1)
    const away = simulate(shot.s, hold(0), 0.02)
    const back = simulate(away.s, hold(2, { fire: true }), 0.8)
    expect(back.shots).toBe(0)
  })

  it('отдача поднимает прицел в очереди и возвращается после неё', () => {
    const r = simulate(createWeaponState(0), hold(0, { fire: true }), 0.8)
    expect(r.s.kickPitch).toBeGreaterThan(0.05)
    const calm = simulate(r.s, hold(0), 1)
    expect(calm.s.kickPitch).toBe(0)
    expect(calm.s.bloom).toBe(0)
  })

  it('на бегу и в прыжке разброс больше', () => {
    const s = createWeaponState(0)
    expect(currentSpread(s, 5.8, false)).toBeGreaterThan(currentSpread(s, 0, false))
    expect(currentSpread(s, 0, true)).toBeGreaterThan(currentSpread(s, 5.8, false))
    expect(currentSpread(createWeaponState(2), 0, false)).toBe(0)
  })

  it('дробинки остаются в конусе и повторяются при том же зерне', () => {
    const d = vec(0, 0, -1)
    for (let i = 0; i < 200; i++) {
      const p = pelletDir(d, 0.07, 42, i)
      expect(angleBetween(d, p)).toBeLessThanOrEqual(0.0701)
      expect(pelletDir(d, 0.07, 42, i)).toEqual(p)
    }
    expect(pelletDir(vec(0, 1, 0), 0.05, 1, 1).y).toBeGreaterThan(0.99)
  })

  it('урон падает с расстоянием, в голову больше', () => {
    expect(damageAt(1, 2, false)).toBe(WEAPONS[1].damage)
    expect(damageAt(1, 20, false)).toBeCloseTo(WEAPONS[1].damage * 0.15)
    expect(damageAt(0, 5, true)).toBeCloseTo(18 * 1.8)
    expect(damageAt(2, 80, true)).toBeGreaterThan(100)
    expect(damageAt(1, 3, false) * WEAPONS[1].pellets).toBeGreaterThan(100)
  })

  it('границы разброса содержат все честные значения', () => {
    for (const w of [0, 1, 2] as const) {
      const [lo, hi] = spreadBounds(w)
      for (const speed of [0, 3, 9]) {
        for (const air of [false, true]) {
          const v = currentSpread({ ...createWeaponState(w), bloom: 0.045 }, speed, air)
          expect(v).toBeGreaterThanOrEqual(lo)
          expect(v).toBeLessThanOrEqual(hi + 1e-9)
        }
      }
    }
  })
})
