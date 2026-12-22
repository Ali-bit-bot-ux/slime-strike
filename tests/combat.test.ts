import { describe, expect, it } from 'vitest'
import type { ShotRequest } from '../src/core/actor'
import type { Pose } from '../src/core/combat'
import { rayPose } from '../src/core/combat'
import { LIME } from '../src/core/config'
import { PoseHistory } from '../src/core/history'
import { resolveShot } from '../src/core/shots'
import { normalize, sub, vec } from '../src/core/vec'
import { getArena } from '../src/core/world'

const { map } = getArena()
const pose = (x: number, z: number, over: Partial<Pose> = {}): Pose => ({ pos: vec(x, 0, z), form: 'human', submerged: false, ...over })
const shoot = (weapon: 0 | 1 | 2, from = vec(-19, 1.45, 8), to = vec(-13, 1.38, 8), spread = 0): ShotRequest => ({
  seq: 1,
  weapon,
  origin: from,
  dir: normalize(sub(to, from)),
  spread,
})

describe('попадания', () => {
  it('различают голову и тело', () => {
    const p = pose(0, -10)
    const east = vec(0, 0, -1)
    expect(rayPose(vec(0, 1.4, 0), east, p, 50)!.head).toBe(true)
    expect(rayPose(vec(0, 0.7, 0), east, p, 50)!.head).toBe(false)
    expect(rayPose(vec(1, 0.7, 0), east, p, 50)).toBeNull()
    expect(rayPose(vec(0, 2.2, 0), east, p, 50)).toBeNull()
    expect(rayPose(vec(0, 0.7, 0), east, p, 5)).toBeNull()
  })

  it('не задевают слизь под краской, но задевают в полёте', () => {
    const d = vec(0, 0, -1)
    expect(rayPose(vec(0, 0.3, 0), d, pose(0, -5, { form: 'slime', submerged: true }), 50)).toBeNull()
    expect(rayPose(vec(0, 0.3, 0), d, pose(0, -5, { form: 'slime' }), 50)).not.toBeNull()
  })

  it('выстрел в голову наносит больше урона', () => {
    const t = [{ id: 5, pose: pose(-13, 8) }]
    const head = resolveShot(map, t, 1, LIME, shoot(0)).damage[0]!
    const body = resolveShot(map, t, 1, LIME, shoot(0, vec(-19, 1.45, 8), vec(-13, 0.7, 8))).damage[0]!
    expect(head.head).toBe(true)
    expect(head.amount).toBeGreaterThan(body.amount * 1.5)
  })

  it('стена закрывает цель', () => {
    const t = [{ id: 5, pose: pose(-13, 0) }]
    const out = resolveShot(map, t, 1, LIME, shoot(0, vec(-19, 1.45, 0), vec(-13, 1, 0)))
    expect(out.damage).toHaveLength(0)
    expect(out.ends[0]!.kind).toBe(1)
    expect(out.stamps.length).toBeGreaterThan(0)
  })

  it('дробовик вблизи выбивает с одного выстрела, а издалека нет', () => {
    const near = resolveShot(map, [{ id: 5, pose: pose(-17, 8) }], 1, LIME, shoot(1, vec(-19, 1.45, 8), vec(-17, 0.8, 8), 0.062))
    expect(near.damage[0]!.amount).toBeGreaterThanOrEqual(100)
    const far = resolveShot(map, [{ id: 5, pose: pose(-5, 9) }], 1, LIME, shoot(1, vec(-19, 1.45, 9), vec(-5, 0.8, 9), 0.062))
    expect(far.damage[0]?.amount ?? 0).toBeLessThan(30)
  })

  it('дробовик красит большое пятно, снайперка — длинную тонкую полосу', () => {
    const down = vec(-15, 0, 8)
    const area = (w: 0 | 1 | 2, to = down, spread = 0.05) =>
      resolveShot(map, [], 1, LIME, shoot(w, vec(-19, 1.45, 8), to, spread)).stamps
    const big = Math.max(...area(1).map((s) => s.r))
    const thin = Math.max(...area(2, vec(5, 1, 9), 0).map((s) => s.r))
    expect(big).toBeGreaterThan(thin * 2)
    expect(area(2, vec(5, 1, 9), 0).length).toBeGreaterThan(15)
  })

  it('выстрел в небо не оставляет клякс на невидимом барьере', () => {
    const out = resolveShot(map, [], 1, LIME, shoot(0, vec(0, 4.5, 0), vec(20, 30, 0)))
    expect(out.ends[0]!.kind).toBe(0)
  })
})

describe('история позиций', () => {
  it('возвращает промежуточное положение и забывает старое', () => {
    const h = new PoseHistory()
    expect(h.at(0)).toBeNull()
    h.push(1, pose(0, 0))
    h.push(1.1, pose(1, 0))
    expect(h.at(1.05)!.pos.x).toBeCloseTo(0.5)
    expect(h.at(5)!.pos.x).toBe(1)
    expect(h.at(0)!.pos.x).toBe(0)
    h.push(9, pose(3, 0))
    expect(h.at(0)!.pos.x).toBe(3)
    h.reset()
    expect(h.at(9)).toBeNull()
  })
})
