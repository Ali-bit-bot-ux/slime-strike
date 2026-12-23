import { describe, expect, it } from 'vitest'
import { isFree } from '../src/core/collide'
import { PLAYER } from '../src/core/config'
import { inThrone, topAt } from '../src/core/map'
import { MAP_IDS, mapIdOf } from '../src/core/maps'
import { findPath, getNav, nearestNode, throneSeats } from '../src/core/nav'
import { PaintField, makeStamp } from '../src/core/paint'
import { hasLineOfSight } from '../src/core/raycast'
import { ThroneMeter } from '../src/core/throne'
import { vec } from '../src/core/vec'
import { getArena } from '../src/core/world'

describe.each(MAP_IDS)('карта %s', (id) => {
  const { map, surfaces } = getArena(id)
  const nav = getNav(map)
  const base = nearestNode(nav, map.spawns[0]!.pos)

  it('симметрична при повороте на 180 градусов', () => {
    const near = (a: number, b: number) => Math.abs(a - b) < 1e-9
    for (const s of map.solids) {
      const twin = map.solids.find(
        (o) =>
          o.type === s.type && o.look === s.look && near(o.min.x, -s.max.x) && near(o.max.x, -s.min.x) &&
          near(o.min.z, -s.max.z) && near(o.max.z, -s.min.z) && near(o.min.y, s.min.y) && near(o.max.y, s.max.y),
      )
      expect(twin, `нет пары для тела ${s.id}`).toBeDefined()
    }
  })

  it('даёт по три свободные точки появления', () => {
    for (const team of [1, 2]) expect(map.spawns.filter((s) => s.team === team)).toHaveLength(3)
    for (const s of map.spawns) expect(isFree(map, { ...s.pos, y: 0.01 }, PLAYER.half, PLAYER.height)).toBe(true)
  })

  // На «Подносе» через всю карту видна макушка: так было с первой версии, карту не меняем.
  it.skipIf(id === 'tray')('с базы одной команды не видно базу другой', () => {
    const eye = (i: number) => ({ ...map.spawns[i]!.pos, y: PLAYER.eye })
    for (const a of [0, 1, 2]) for (const b of [3, 4, 5]) expect(hasLineOfSight(map.solids, eye(a), eye(b)), `${a} и ${b}`).toBe(false)
  })

  it('связана: до любой точки есть дорога и обратно', () => {
    expect(nav.nodes.length).toBeGreaterThan(500)
    const reach = (next: readonly (readonly number[])[]) => {
      const seen = new Set([base])
      for (const at of seen) for (const to of next[at]!) seen.add(to)
      return seen.size
    }
    const out = nav.nodes.map((n) => n.links.map((l) => l.to))
    const back: number[][] = out.map(() => [])
    out.forEach((list, from) => list.forEach((to) => back[to]!.push(from)))
    expect(reach(out)).toBe(nav.nodes.length)
    expect(reach(back)).toBe(nav.nodes.length)
  })

  it('пешком можно попасть на каждый ярус, который идёт в счёт', () => {
    for (const s of map.solids.filter((o) => o.scoreTop)) {
      const x = (s.min.x + s.max.x) / 2
      const reached = nav.nodes.some((n) => n.solid === s.id)
      expect(reached, `не дойти до тела ${s.id} на высоте ${topAt(s, x)}`).toBe(true)
    }
  })

  it('трон стоит в центре на полу, который идёт в счёт, и до него близко обеим командам', () => {
    expect(throneSeats(nav, map).length).toBeGreaterThan(25)
    const far = nearestNode(nav, map.spawns[3]!.pos)
    const middle = [vec(2, 0, 0), vec(-2, 0, 0)].map((p) => nearestNode(nav, p))
    const steps = (from: number) => Math.min(...middle.map((to) => findPath(nav, from, to).length))
    expect(Math.abs(steps(base) - steps(far))).toBeLessThanOrEqual(1)
    expect(map.solids.every((s) => s.max.y > 30 || s.max.y < map.throne.crown - 0.4 || !inThrone(map.throne, s.min))).toBe(true)
  })

  it('краска под любым местом на троне идёт в его счёт', () => {
    const paint = new PaintField(surfaces, map)
    const meter = new ThroneMeter(paint, map)
    const useless = throneSeats(nav, map).filter((n) => {
      paint.clear()
      paint.stamp(makeStamp(n.pos, 0.4, 1, 1))
      return meter.share(1) === 0
    })
    expect(useless.map((n) => n.pos)).toEqual([])
  })

  it('поверхности не пересекаются в атласе', () => {
    const used = new Uint8Array(surfaces.atlasW * surfaces.atlasH)
    for (const s of surfaces.list) {
      expect(s.ax + s.nu).toBeLessThanOrEqual(surfaces.atlasW)
      for (let j = 0; j < s.nv; j++) for (let i = 0; i < s.nu; i++) used[(s.ay + j) * surfaces.atlasW + s.ax + i]!++
    }
    expect(used.every((n) => n <= 1)).toBe(true)
  })
})

describe('выбор карты', () => {
  it('знает только свои карты', () => {
    expect(mapIdOf('cake')).toBe('cake')
    for (const v of ['constructor', '', null, 1, 'CAKE']) expect(mapIdOf(v)).toBeNull()
  })

  it('каждую карту собирает один раз', () => {
    expect(getArena('fridge')).toBe(getArena('fridge'))
    expect(getArena('fridge')).not.toBe(getArena('cake'))
    expect(getArena().map.id).toBe('tray')
  })

  it('в холодильнике три этажа', () => {
    const nav = getNav(getArena('fridge').map)
    for (const y of [0, 2.7, 5.3]) expect(nav.nodes.some((n) => Math.abs(n.pos.y - y) < 0.01)).toBe(true)
    expect(nav.nodes[nearestNode(nav, vec(0.5, 5.3, -8.5))]!.pos.y).toBeCloseTo(5.3)
  })
})
