import type { Team } from './config'
import { PAINT } from './config'
import type { ArenaMap } from './map'
import { containsPoint } from './map'
import { hash2 } from './rng'
import type { Surface, SurfaceSet } from './surfaces'
import { cellPoint, project } from './surfaces'
import type { Vec3 } from './vec'

/** Клякса в целых числах. По сети ходят только такие записи, текстуры не передаются. */
export interface Stamp {
  readonly x: number
  readonly y: number
  readonly z: number
  readonly r: number
  readonly seed: number
  readonly team: Team
}

export type CellValue = 0 | Team

export interface Coverage {
  readonly lime: number
  readonly berry: number
  readonly total: number
}

const Q = PAINT.quant

export const makeStamp = (p: Vec3, radius: number, seed: number, team: Team): Stamp => ({
  x: Math.round(p.x * Q),
  y: Math.round(p.y * Q),
  z: Math.round(p.z * Q),
  r: Math.max(1, Math.min(PAINT.maxRadius * Q, Math.round(radius * Q))),
  seed: seed & 0xffff,
  team,
})

/*
 * Направления лепестков заданы числами, а не Math.cos/sin: результат тригонометрии
 * в разных браузерах может отличаться в последнем знаке, и краска бы разошлась.
 */
const DIRS: readonly (readonly [number, number])[] = [
  [1, 0], [0.92388, 0.38268], [0.70711, 0.70711], [0.38268, 0.92388],
  [0, 1], [-0.38268, 0.92388], [-0.70711, 0.70711], [-0.92388, 0.38268],
  [-1, 0], [-0.92388, -0.38268], [-0.70711, -0.70711], [-0.38268, -0.92388],
  [0, -1], [0.38268, -0.92388], [0.70711, -0.70711], [0.92388, -0.38268],
]

const LOBES = 6
const DROPS = 3
const REACH = 1.6

interface Blob {
  readonly du: number
  readonly dv: number
  readonly r2: number
}

/** Форма кляксы в долях радиуса: круг, лепестки по краю и отлетевшие капли. */
const splatShape = (seed: number): readonly Blob[] => {
  const blobs: Blob[] = [{ du: 0, dv: 0, r2: 0.76 * 0.76 }]
  for (let i = 0; i < LOBES + DROPS; i++) {
    const h = hash2(seed, i)
    const isDrop = i >= LOBES
    const slot = isDrop ? h % 16 : Math.floor((i * 16) / LOBES) + (h % 3)
    const dir = DIRS[slot % 16]!
    const a = ((h >>> 8) & 255) / 255
    const b = ((h >>> 16) & 255) / 255
    const dist = isDrop ? 1.05 + a * 0.4 : 0.5 + a * 0.25
    const rad = isDrop ? 0.08 + b * 0.1 : 0.32 + b * 0.16
    blobs.push({ du: dir[0] * dist, dv: dir[1] * dist, r2: rad * rad })
  }
  return blobs
}

const inSplat = (blobs: readonly Blob[], du: number, dv: number): boolean => {
  for (const b of blobs) {
    const x = du - b.du
    const y = dv - b.dv
    if (x * x + y * y <= b.r2) return true
  }
  return false
}

/**
 * Поле краски. Клетки хранятся в одном массиве-атласе и меняются на месте:
 * это десятки тысяч клеток на каждый выстрел, копировать их нельзя.
 */
export class PaintField {
  readonly cells: Uint8Array
  readonly surfaces: SurfaceSet
  /** 1 — клетка пола участвует в счёте. */
  private readonly counted: Uint8Array
  private readonly totals: [number, number, number] = [0, 0, 0]
  private readonly totalCounted: number
  /** Строки атласа, изменённые с последнего takeDirty. */
  private dirtyFrom = Infinity
  private dirtyTo = -1

  constructor(surfaces: SurfaceSet, map: ArenaMap) {
    this.surfaces = surfaces
    this.cells = new Uint8Array(surfaces.atlasW * surfaces.atlasH)
    this.counted = new Uint8Array(this.cells.length)
    let total = 0
    for (const s of surfaces.list) {
      if (!s.scoring) continue
      for (let j = 0; j < s.nv; j++) {
        for (let i = 0; i < s.nu; i++) {
          const p = cellPoint(s, i, j, 0.05)
          if (map.solids.some((o) => o.id !== s.solid && containsPoint(o, p))) continue
          this.counted[this.index(s, i, j)] = 1
          total++
        }
      }
    }
    this.totalCounted = total
    this.totals[0] = total
  }

  /** Номера клеток пола, которые идут в счёт и лежат в нужном месте. */
  countedCells(where: (p: Vec3) => boolean): Int32Array {
    const out: number[] = []
    for (const s of this.surfaces.list) {
      if (!s.scoring) continue
      for (let j = 0; j < s.nv; j++) {
        for (let i = 0; i < s.nu; i++) {
          const at = this.index(s, i, j)
          if (this.counted[at] && where(cellPoint(s, i, j))) out.push(at)
        }
      }
    }
    return Int32Array.from(out)
  }

  private index(s: Surface, i: number, j: number): number {
    return (s.ay + j) * this.surfaces.atlasW + s.ax + i
  }

  /** Наносит кляксу. Возвращает, сколько клеток пола сменили цвет на цвет команды. */
  stamp(st: Stamp): number {
    const c: Vec3 = { x: st.x / Q, y: st.y / Q, z: st.z / Q }
    const r = st.r / Q
    const blobs = splatShape(st.seed)
    let gained = 0
    for (const s of this.surfaces.list) {
      const { u, v, d } = project(s, c)
      if (d < -0.05 || d >= r) continue
      const flat = Math.sqrt(r * r - d * d)
      const reach = flat * REACH
      if (u < -reach || v < -reach || u > s.width + reach || v > s.height + reach) continue
      gained += this.stampSurface(s, u, v, flat, reach, blobs, st.team)
    }
    return gained
  }

  private stampSurface(
    s: Surface,
    u: number,
    v: number,
    flat: number,
    reach: number,
    blobs: readonly Blob[],
    team: Team,
  ): number {
    const du = s.width / s.nu
    const dv = s.height / s.nv
    const i0 = Math.max(0, Math.floor((u - reach) / du))
    const i1 = Math.min(s.nu - 1, Math.ceil((u + reach) / du))
    const j0 = Math.max(0, Math.floor((v - reach) / dv))
    const j1 = Math.min(s.nv - 1, Math.ceil((v + reach) / dv))
    let gained = 0
    for (let j = j0; j <= j1; j++) {
      const rv = ((j + 0.5) * dv - v) / flat
      for (let i = i0; i <= i1; i++) {
        const ru = ((i + 0.5) * du - u) / flat
        if (inSplat(blobs, ru, rv)) gained += this.setCell(this.index(s, i, j), team)
      }
    }
    if (j1 >= j0) this.markDirty(s.ay + j0, s.ay + j1)
    return gained
  }

  private setCell(idx: number, team: Team): number {
    const old = this.cells[idx]!
    if (old === team) return 0
    this.cells[idx] = team
    if (!this.counted[idx]) return 0
    this.totals[old as CellValue]--
    this.totals[team]++
    return 1
  }

  private markDirty(from: number, to: number): void {
    this.dirtyFrom = Math.min(this.dirtyFrom, from)
    this.dirtyTo = Math.max(this.dirtyTo, to)
  }

  /** Диапазон изменённых строк атласа для обновления текстуры. */
  takeDirty(): { readonly from: number; readonly to: number } | null {
    if (this.dirtyTo < 0) return null
    const out = { from: this.dirtyFrom, to: this.dirtyTo }
    this.dirtyFrom = Infinity
    this.dirtyTo = -1
    return out
  }

  sample(surface: number, u: number, v: number): CellValue {
    const s = this.surfaces.list[surface]
    if (!s) return 0
    const i = Math.floor((u / s.width) * s.nu)
    const j = Math.floor((v / s.height) * s.nv)
    if (i < 0 || j < 0 || i >= s.nu || j >= s.nv) return 0
    return this.cells[this.index(s, i, j)] as CellValue
  }

  samplePoint(surface: number, p: Vec3): CellValue {
    const s = this.surfaces.list[surface]
    if (!s) return 0
    const { u, v } = project(s, p)
    return this.sample(surface, u, v)
  }

  /** Цвет верха твёрдого тела под точкой. */
  sampleTop(solid: number, p: Vec3): CellValue {
    const id = solid >= 0 ? this.surfaces.byFace[solid * 6 + 4]! : -1
    return id >= 0 ? this.samplePoint(id, p) : 0
  }

  coverage(): Coverage {
    const t = this.totalCounted || 1
    return { lime: this.totals[1] / t, berry: this.totals[2] / t, total: this.totalCounted }
  }

  /** Доля площади не своей команды в круге на полу: ботам нужно знать, где красить. */
  ratioAround(solid: number, p: Vec3, radius: number, team: Team): number {
    const id = solid >= 0 ? this.surfaces.byFace[solid * 6 + 4]! : -1
    const s = this.surfaces.list[id]
    if (!s) return 0
    const { u, v } = project(s, p)
    let foreign = 0
    let all = 0
    for (let a = -radius; a <= radius; a += 0.5) {
      for (let b = -radius; b <= radius; b += 0.5) {
        if (u + a < 0 || v + b < 0 || u + a > s.width || v + b > s.height) continue
        all++
        if (this.sample(id, u + a, v + b) !== team) foreign++
      }
    }
    return all ? foreign / all : 0
  }

  clear(): void {
    this.cells.fill(0)
    this.totals[0] = this.totalCounted
    this.totals[1] = 0
    this.totals[2] = 0
    this.markDirty(0, this.surfaces.atlasH - 1)
  }

  /** Контрольная сумма: по ней сверяем, что у всех игроков одинаковая краска. */
  hash(): number {
    let h = 0x811c9dc5
    for (let i = 0; i < this.cells.length; i++) h = Math.imul(h ^ this.cells[i]!, 0x01000193)
    return h >>> 0
  }

  /** Сжатие повторов: байт = цвет (2 бита) + длина (6 бит, 63 — продолжение в двух байтах). */
  encode(): Uint8Array {
    const out: number[] = []
    const n = this.cells.length
    let i = 0
    while (i < n) {
      const c = this.cells[i]!
      let run = 1
      while (i + run < n && this.cells[i + run] === c && run < 65535) run++
      if (run < 63) out.push((c << 6) | run)
      else out.push((c << 6) | 63, run & 255, run >> 8)
      i += run
    }
    return Uint8Array.from(out)
  }

  /** Загружает снимок. false — данные повреждены, поле не меняется. */
  load(data: Uint8Array): boolean {
    const next = decodeRuns(data, this.cells.length)
    if (!next) return false
    this.cells.set(next)
    this.totals.fill(0)
    for (let i = 0; i < next.length; i++) {
      if (this.counted[i]) this.totals[next[i] as CellValue]++
    }
    this.markDirty(0, this.surfaces.atlasH - 1)
    return true
  }
}

const decodeRuns = (data: Uint8Array, size: number): Uint8Array | null => {
  const next = new Uint8Array(size)
  let at = 0
  for (let i = 0; i < data.length; i++) {
    const c = data[i]! >> 6
    let run = data[i]! & 63
    if (run === 63) {
      if (i + 2 >= data.length) return null
      run = data[i + 1]! | (data[i + 2]! << 8)
      i += 2
    }
    if (c > 2 || run === 0 || at + run > size) return null
    next.fill(c, at, at + run)
    at += run
  }
  return at === size ? next : null
}
