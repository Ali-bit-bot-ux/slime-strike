import { describe, expect, it } from 'vitest'
import { isFree } from '../src/core/collide'
import { PLAYER } from '../src/core/config'
import { topAt } from '../src/core/map'
import { hasLineOfSight, raycast } from '../src/core/raycast'
import { cellPoint, project } from '../src/core/surfaces'
import { vec } from '../src/core/vec'
import { getArena } from '../src/core/world'

const { map, surfaces } = getArena()

describe('арена', () => {
  it('симметрична при повороте на 180 градусов', () => {
    for (const s of map.solids) {
      const twin = map.solids.find(
        (o) =>
          Math.abs(o.min.x + s.max.x) < 1e-9 &&
          Math.abs(o.min.z + s.max.z) < 1e-9 &&
          Math.abs(o.max.x + s.min.x) < 1e-9 &&
          o.max.y === s.max.y &&
          o.type === s.type,
      )
      expect(twin, `нет пары для тела ${s.id}`).toBeDefined()
    }
  })

  it('даёт по три свободные точки появления каждой команде', () => {
    expect(map.spawns.filter((s) => s.team === 1)).toHaveLength(3)
    expect(map.spawns.filter((s) => s.team === 2)).toHaveLength(3)
    for (const s of map.spawns) expect(isFree(map, { ...s.pos, y: 0.01 }, PLAYER.half, PLAYER.height)).toBe(true)
  })

  it('имеет второй ярус, на который ведут подъёмы', () => {
    const ramps = map.solids.filter((s) => s.type === 'ramp')
    expect(ramps).toHaveLength(2)
    for (const r of ramps) {
      const high = r.type === 'ramp' && r.dir === 'x+' ? r.max.x : r.min.x
      expect(topAt(r, high)).toBeCloseTo(3)
    }
  })
})

describe('луч', () => {
  it('попадает в пол и возвращает нормаль вверх', () => {
    const h = raycast(map.solids, vec(-19, 2, 0), vec(0, -1, 0), 10)!
    expect(h.dist).toBeCloseTo(2)
    expect(h.normal.y).toBe(1)
    expect(h.face).toBe(4)
  })

  it('попадает в наклон подъёма', () => {
    const h = raycast(map.solids, vec(-8.75, 5, -13.5), vec(0, -1, 0), 10)!
    expect(h.point.y).toBeCloseTo(1.5)
    expect(h.normal.x).toBeLessThan(0)
  })

  it('не видит сквозь щит базы, но видит поверх него', () => {
    expect(hasLineOfSight(map.solids, vec(-19, 1, 0), vec(-12, 1, 0))).toBe(false)
    expect(hasLineOfSight(map.solids, vec(-19, 3, 0), vec(-12, 3, 0))).toBe(true)
  })

  it('пролетает под мостом', () => {
    expect(hasLineOfSight(map.solids, vec(-4, 1, 0), vec(4, 1, 0))).toBe(true)
    expect(hasLineOfSight(map.solids, vec(-4, 2.75, 0), vec(4, 2.75, 0))).toBe(false)
  })
})

describe('поверхности', () => {
  it('не пересекаются в атласе', () => {
    const used = new Uint8Array(surfaces.atlasW * surfaces.atlasH)
    for (const s of surfaces.list) {
      expect(s.ax + s.nu).toBeLessThanOrEqual(surfaces.atlasW)
      expect(s.ay + s.nv).toBeLessThanOrEqual(surfaces.atlasH)
      for (let j = 0; j < s.nv; j++) {
        for (let i = 0; i < s.nu; i++) used[(s.ay + j) * surfaces.atlasW + s.ax + i]!++
      }
    }
    expect(used.every((n) => n <= 1)).toBe(true)
  })

  it('переводят клетку в точку и обратно', () => {
    for (const s of surfaces.list) {
      const { u, v, d } = project(s, cellPoint(s, 0, 0))
      expect(u).toBeCloseTo((0.5 * s.width) / s.nu)
      expect(v).toBeCloseTo((0.5 * s.height) / s.nv)
      expect(d).toBeCloseTo(0)
    }
  })
})
