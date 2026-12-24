import { describe, expect, it } from 'vitest'
import type { Frame } from '../src/app/frame'
import { trackDeath } from '../src/app/death'
import { HostSession } from '../src/app/hostSession'
import { IDLE_INPUT } from '../src/core/actor'
import type { GameEvent } from '../src/core/events'
import type { BoxSolid } from '../src/core/map'
import { MAP_IDS } from '../src/core/maps'
import { hasLineOfSight } from '../src/core/raycast'
import { createRng } from '../src/core/rng'
import type { Vec3 } from '../src/core/vec'
import { distance, sub, vec } from '../src/core/vec'
import { getArena } from '../src/core/world'
import type { Target } from '../src/render/killCam'
import { KillCam, LOOK_BACK } from '../src/render/killCam'
import { canRead } from '../src/render/sight'

const wall: BoxSolid = { ...(getArena().map.solids.find((s) => s.type === 'box') as BoxSolid), id: 900, min: vec(-5, 0, -0.5), max: vec(5, 4, 0.5) }
const low: BoxSolid = { ...wall, max: vec(5, 1, 0.5) }

/** Расстояние от точки до бруска. */
const gapTo = (s: BoxSolid, p: Vec3): number => {
  const out = (v: number, lo: number, hi: number) => Math.max(lo - v, 0, v - hi)
  return Math.hypot(out(p.x, s.min.x, s.max.x), out(p.y, s.min.y, s.max.y), out(p.z, s.min.z, s.max.z))
}

const foe = (over: Partial<Parameters<typeof canRead>[0]> = {}) => ({ id: 2, team: 2 as const, alive: true, submerged: false, form: 'human' as const, pos: vec(0, 0, -6), ...over })
const eye = vec(0, 1.45, 6)

describe('чьи имена видны', () => {
  it('имя врага видно, когда виден он сам', () => {
    expect(canRead(foe(), 1, eye, [])).toBe(true)
    expect(canRead(foe(), 1, eye, [low])).toBe(true)
  })

  it('стена и слизь врага не выдают', () => {
    expect(canRead(foe(), 1, eye, [wall])).toBe(false)
    expect(canRead(foe({ form: 'slime', submerged: true }), 1, eye, [])).toBe(false)
  })

  it('своих видно и сквозь стену, выбитых не видно вовсе', () => {
    expect(canRead(foe({ team: 1 }), 1, eye, [wall])).toBe(true)
    expect(canRead(foe({ team: 1, alive: false }), 1, eye, [])).toBe(false)
  })

  it('того, кто выбил, видно всегда, даже слизью', () => {
    expect(canRead(foe({ form: 'slime', submerged: true }), 1, eye, [wall], 2)).toBe(true)
  })
})

describe('кто выбил', () => {
  const base = new HostSession({ map: 'tray', mode: 'paint', teamSize: 2, difficulty: 'normal', seed: 5 }, { id: 1, name: 'Я', team: 1 }).frame()
  const other = base.actors.find((a) => a.team === 2)!
  const dead: Frame = { ...base, self: { ...base.self, alive: false } }
  const kill = (by: number, to: number): GameEvent => ({ k: 'kill', by, to, weapon: 2, head: false })

  it('запоминает убийцу, пока игрок не вернулся', () => {
    const first = trackDeath(null, dead, [kill(other.id, 1)])
    expect(first).toEqual({ id: other.id, name: other.name, team: 2, weapon: 2 })
    expect(trackDeath(first, dead, [])).toBe(first)
    expect(trackDeath(first, base, [])).toBeNull()
  })

  it('чужая гибель и неизвестный убийца камеру не занимают', () => {
    expect(trackDeath(null, dead, [kill(1, other.id)])).toBeNull()
    expect(trackDeath(null, dead, [kill(77, 1)])).toBeNull()
  })
})

describe('камера выбитого', () => {
  const DT = 1 / 60
  const killer = (pos: Vec3, over: Partial<Target> = {}): Target => ({ pos, yaw: 0, form: 'human', alive: true, ...over })
  const later = (cam: KillCam, solids: readonly BoxSolid[], t: Target | undefined, seconds: number) =>
    Array.from({ length: Math.round(seconds / DT) }, () => cam.update(solids, vec(0, 0, 8), t, DT)).at(-1)!

  it('сначала смотрит на убийцу с места гибели, потом летит за ним', () => {
    const cam = new KillCam()
    const start = later(cam, [], killer(vec(0, 0, -8)), LOOK_BACK / 2)
    expect(distance(start.eye, vec(0, 1, 8))).toBeLessThan(2)
    expect(start.target.z).toBeCloseTo(-8, 1)
    const follow = later(cam, [], killer(vec(0, 0, -8)), LOOK_BACK + 0.2)
    expect(distance(follow.eye, vec(0, 1, -8))).toBeLessThan(5)
    // Убийца смотрит в -Z, значит камера у него за спиной.
    expect(follow.eye.z).toBeGreaterThan(-8)
  })

  it('если убийцу тоже выбили, остаётся на месте и не прыгает за ним на базу', () => {
    const cam = new KillCam()
    const before = later(cam, [], killer(vec(0, 0, -8)), 1.5)
    later(cam, [], killer(vec(0, 0, -8), { alive: false }), 0.2)
    expect(later(cam, [], killer(vec(20, 0, 20)), 0.5).eye).toEqual(before.eye)
    expect(later(cam, [], undefined, 0.5).eye).toEqual(before.eye)
  })

  it('работает, даже если убийца пропал сразу', () => {
    const shot = later(new KillCam(), [], undefined, 1)
    expect(Object.values(shot.eye).every(Number.isFinite)).toBe(true)
    expect(distance(shot.eye, shot.target)).toBeGreaterThan(0.1)
  })

  const side: BoxSolid = { ...wall, min: vec(0.35, -5, -50), max: vec(3, 9, 50) }
  const behind: BoxSolid = { ...wall, min: vec(-50, -5, 0.5), max: vec(50, 9, 3) }
  const HEAD = vec(0, 1.45, 0)

  it('не заглядывает внутрь стены, когда убийца бежит вплотную к ней', () => {
    for (let yaw = 0; yaw < Math.PI * 2; yaw += 0.02) {
      const shot = later(new KillCam(), [side], killer(vec(0, 0, 0), { yaw }), 2)
      expect(side.min.x - shot.eye.x).toBeGreaterThan(0.11)
    }
  })

  it('не мечется вокруг убийцы, который целится, стоя спиной к стене', () => {
    const cam = new KillCam()
    const t = (yaw: number) => killer(vec(0, 0, 0), { yaw })
    let last = later(cam, [behind], t(0), 1.5).eye
    let path = 0
    for (let i = 0; i < 240; i++) {
      const { eye: now } = cam.update([behind], vec(0, 0, 8), t(Math.sin(i / 20) * 0.12), DT)
      path += distance(now, last)
      last = now
      expect(distance(now, HEAD)).toBeGreaterThan(1)
    }
    expect(path).toBeLessThan(6)
  })

  it('возвращается за спину, когда убийца выбежал на простор', () => {
    const cam = new KillCam()
    later(cam, [behind], killer(vec(0, 0, 0)), 1.5)
    const shot = later(cam, [behind], killer(vec(0, 0, -8)), 1.5)
    expect(shot.eye.z).toBeGreaterThan(-8 + 2.5)
    expect(Math.abs(shot.eye.x)).toBeLessThan(0.5)
  })

  it('под низким потолком остаётся под ним, даже если убийца слизь', () => {
    const roof: BoxSolid = { ...wall, min: vec(-20, 0.62, -20), max: vec(20, 0.9, 20) }
    expect(later(new KillCam(), [roof], killer(vec(0, 0, 0), { form: 'slime' }), 1.5).eye.y).toBeLessThan(0.62)
  })

  it.each(MAP_IDS)('на карте %s не прячется за стену и не упирается в затылок', (id) => {
    const { map } = getArena(id)
    const rng = createRng(3)
    const spots = [...map.solids].flatMap((s) => {
      const p = vec(s.min.x + rng() * (s.max.x - s.min.x), s.max.y, s.min.z + rng() * (s.max.z - s.min.z))
      const free = s.type === 'box' && Math.abs(p.x) < map.halfX - 0.5 && Math.abs(p.z) < map.halfZ - 0.5
      return free && !map.solids.some((o) => o.id !== s.id && p.x > o.min.x - 0.4 && p.x < o.max.x + 0.4 && p.z > o.min.z - 0.4 && p.z < o.max.z + 0.4 && o.max.y > p.y && o.min.y < p.y + 1.7) ? [p] : []
    })
    expect(spots.length).toBeGreaterThan(5)
    for (const p of spots) {
      for (const yaw of [0, 1.6, 3.1, -1.6]) {
        const cam = new KillCam()
        const t = killer(p, { yaw })
        const shot = Array.from({ length: 150 }, () => cam.update(map.solids, vec(0, 3, 0), t, DT)).at(-1)!
        const head = vec(p.x, p.y + 1.45, p.z)
        expect(hasLineOfSight(map.solids, shot.eye, head)).toBe(true)
        expect(distance(shot.eye, head)).toBeGreaterThan(1.2)
        // Ближняя плоскость камеры не должна резать ни одну стену, даже углом.
        for (const o of map.solids) if (o.type === 'box') expect(gapTo(o, shot.eye)).toBeGreaterThan(0.1)
      }
    }
  })

  it.each(MAP_IDS)('в настоящем бою на карте %s почти не дёргается', (map) => {
    const match = new HostSession({ map, mode: 'brawl', teamSize: 3, difficulty: 'normal', seed: 11, goal: 999 }, null)
    const jumps = match.frame().actors.map(() => 0)
    let watch = new Map<number, { readonly cam: KillCam; readonly from: Vec3 | null }>()
    let deaths = 0
    for (let i = 0; i < 25 / DT; i++) {
      match.update(DT, IDLE_INPUT)
      match.drain()
      // Каждые три секунды «умираем» заново и следим сразу за всеми.
      const age = (i * DT) % 3
      if (age < DT) watch = new Map()
      const f = match.frame()
      for (const [n, a] of f.actors.entries()) {
        const w = watch.get(a.id) ?? { cam: new KillCam(), from: null }
        if (age < DT) deaths++
        const { eye: now } = w.cam.update(f.map.solids, vec(0, 5, 0), a, DT)
        // Считаем только сдвиг относительно убийцы: его собственный бег не рывок.
        const from = a.alive && age > LOOK_BACK + DT ? sub(now, a.pos) : null
        if (from && w.from && distance(from, w.from) > 0.6) jumps[n]!++
        watch.set(a.id, { cam: w.cam, from })
      }
    }
    expect(jumps.reduce((x, y) => x + y, 0) / deaths).toBeLessThan(0.9)
  })
})
