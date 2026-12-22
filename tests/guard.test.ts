import { describe, expect, it } from 'vitest'
import { BERRY, LIME } from '../src/core/config'
import { vec } from '../src/core/vec'
import { HostClock } from '../src/net/clock'
import { PlayerGuard } from '../src/net/guard'
import type { ActorSnap, PlayerReport } from '../src/net/protocol'
import { ActorTrack } from '../src/net/track'
import { makeEnv, paintAt, standAt } from './helpers'

const report = (over: Partial<PlayerReport>): PlayerReport => ({
  epoch: 1, pos: vec(-19, 0, 9), vel: vec(0, 0, 0), yaw: 0, pitch: 0, form: 'human', climb: -1, weapon: 0, ...over,
})

describe('сторож движения', () => {
  it('пропускает честный бег и плавание, останавливает ускорение', () => {
    const env = makeEnv(LIME)
    const g = new PlayerGuard(vec(-19, 0, 9), 0)
    for (let i = 1; i <= 60; i++) expect(g.move(report({ pos: vec(-19 + i * (9.4 / 30), 0, 9) }), env, i / 30)).not.toBeNull()
    const fast = new PlayerGuard(vec(-19, 0, 9), 0)
    const results = Array.from({ length: 30 }, (_, i) => fast.move(report({ pos: vec(-19 + (i + 1) * 0.9, 0, 9) }), env, (i + 1) / 30))
    expect(results).toContain(null)
  })

  it('не пускает в стены, за борт и под пол', () => {
    const env = makeEnv(LIME)
    for (const pos of [vec(-16, 0.5, 0), vec(-22.5, 0, 0), vec(-19, -1, 0)]) {
      expect(new PlayerGuard(vec(-18.5, 0, 0), 0).move(report({ pos }), env, 1)).toBeNull()
    }
  })

  it('верит ползанию только по своей закрашенной стене рядом', () => {
    const env = makeEnv(LIME)
    const pos = vec(-19, 1.5, 14.64)
    paintAt(env, vec(-19, 1.7, 14.98), 1, LIME)
    const wall = env.paint.surfaces.list.find((s) => s.n.z === -1 && Math.abs(s.origin.z - 15) < 0.01)!
    const at = (over: Partial<PlayerReport>, e = env) => new PlayerGuard(pos, 0).move(report({ pos, form: 'slime', ...over }), e, 1)!
    expect(at({ climb: wall.id }).climb).toBe(wall.id)
    expect(at({ climb: 0 }).climb).toBe(-1)
    expect(at({ climb: 4096 }).climb).toBe(-1)
    expect(at({ climb: wall.id }, { ...env, team: BERRY }).climb).toBe(-1)
  })

  it('кончившиеся патроны нельзя выдумать, слизь их возвращает', () => {
    const env = makeEnv(LIME)
    paintAt(env, vec(-19, 0, 9), 1.5, LIME)
    const g = new PlayerGuard(vec(-19, 0, 9), 0)
    const body = g.move(report({}), env, 0)!
    const shot = { seq: 1, weapon: 2 as const, origin: vec(-19, 1.45, 9), dir: vec(0, 0, -1), spread: 0 }
    let time = 0
    let seq = 0
    const fire = () => g.shot({ ...shot, seq: ++seq }, body, env, (time += 1.3))
    expect(Array.from({ length: 25 }, fire).filter(Boolean)).toHaveLength(20)
    for (let i = 0; i < 90; i++) g.move(report({ form: 'slime' }), env, (time += 1 / 30))
    expect(fire()).not.toBeNull()
    expect(g.shot({ ...shot, seq: ++seq, origin: vec(5, 1.45, 9) }, body, env, (time += 2))).toBeNull()
  })
})

describe('сторож стрельбы', () => {
  const body = { ...standAt(-19, 0, 9) }
  const shot = (seq: number, weapon: 0 | 1 | 2 = 0) => ({ seq, weapon, origin: vec(-19, 1.45, 9), dir: vec(0, 0, -1), spread: 0 })

  it('номера идут только вперёд: удобный разброс не выбрать', () => {
    const env = makeEnv(LIME)
    const g = new PlayerGuard(vec(-19, 0, 9), 0)
    expect(g.shot(shot(7), body, env, 1)).not.toBeNull()
    expect(g.shot(shot(7), body, env, 2)).toBeNull()
    expect(g.shot(shot(900), body, env, 3)).toBeNull()
    expect(g.shot(shot(901), body, env, 4)).not.toBeNull()
    g.shot(shot(0xffff), body, env, 5)
    expect(g.shot(shot(0), body, env, 6)).not.toBeNull()
  })

  it('из всех стволов сразу стрелять нельзя', () => {
    const env = makeEnv(LIME)
    const g = new PlayerGuard(vec(-19, 0, 9), 0)
    expect(g.shot(shot(1, 0), body, env, 1)).not.toBeNull()
    expect(g.shot(shot(2, 2), body, env, 1.05)).toBeNull()
    expect(g.shot(shot(3, 1), body, env, 1.5)).not.toBeNull()
  })

  it('за стену дуло не просунуть', () => {
    const env = makeEnv(LIME)
    const near = standAt(-16.9, 0, 0)
    const g = new PlayerGuard(near.pos, 0)
    expect(g.shot({ ...shot(1), origin: vec(-15.45, 1.45, 0) }, near, env, 1)).toBeNull()
  })

  it('из слизи нельзя выстрелить раньше конца выхода', () => {
    const env = makeEnv(LIME)
    paintAt(env, vec(-19, 0, 9), 1.5, LIME)
    const g = new PlayerGuard(vec(-19, 0, 9), 0)
    expect(g.move(report({ form: 'slime' }), env, 1)!.form).toBe('slime')
    expect(g.move(report({ form: 'human' }), env, 1.05)!.form).toBe('exiting')
    expect(g.move(report({ form: 'human' }), env, 1.31)!.form).toBe('human')
  })

  it('возврат на место не даёт телепортироваться шажками', () => {
    const env = makeEnv(LIME)
    const g = new PlayerGuard(vec(-19, 0, 9), 0)
    let x = -19
    for (let i = 0; i < 60; i++) {
      g.move(report({ pos: vec(99, 0, 0) }), env, 1)
      g.correct(vec(x, 0, 9))
      if (g.move(report({ pos: vec(x + 0.8, 0, 9) }), env, 1)) x += 0.8
    }
    expect(x).toBeLessThan(-11)
  })
})

describe('сглаживание чужих', () => {
  const snap = (x: number, epoch = 1): ActorSnap => ({
    id: 1, pos: vec(x, 0, 0), yaw: 0, pitch: 0, form: 'human', climb: -1, weapon: 0, alive: true, grounded: true, shielded: false,
    submerged: false, hp: 100, epoch, respawnLeft: 0, kills: 0, deaths: 0, painted: 0,
  })

  it('идёт плавно между снимками, но не летит через карту при появлении', () => {
    const t = new ActorTrack()
    expect(t.at(1)).toBeNull()
    t.push(1, snap(0))
    t.push(1.1, snap(1))
    t.push(1.05, snap(99))
    expect(t.at(1.05)!.snap.pos.x).toBeCloseTo(0.5)
    expect(t.at(1.05)!.speed).toBeCloseTo(10)
    expect(t.at(3)!.snap.pos.x).toBe(1)
    t.push(1.2, snap(-20, 2))
    expect(t.at(1.15)!.snap.pos.x).toBe(-20)
    expect(t.latest!.epoch).toBe(2)
  })

  it('часы не дёргаются от задержавшегося пакета', () => {
    const c = new HostClock()
    c.sample(10, 0)
    c.sample(10.4, 0.5)
    expect(c.at(0.5)).toBeGreaterThan(10.49)
    c.sample(11.2, 1)
    expect(c.at(1)).toBeCloseTo(11.2)
  })
})
