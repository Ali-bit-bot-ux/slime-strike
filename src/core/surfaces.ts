import { PAINT } from './config'
import type { ArenaMap, Look, Solid } from './map'
import { containsPoint } from './map'
import type { Face } from './raycast'
import { FACE_NORMALS, rampNormal } from './raycast'
import type { Vec3 } from './vec'
import { addScaled, dot, scale, sub, vec } from './vec'

/** Прямоугольная поверхность, на которую ложится краска. Клетки лежат в общем атласе. */
export interface Surface {
  readonly id: number
  readonly solid: number
  readonly face: Face
  readonly look: Look
  readonly origin: Vec3
  readonly u: Vec3
  readonly v: Vec3
  readonly n: Vec3
  readonly width: number
  readonly height: number
  readonly nu: number
  readonly nv: number
  readonly ax: number
  readonly ay: number
  /** Считается ли площадь в счёт матча. */
  readonly scoring: boolean
}

export interface SurfaceSet {
  readonly list: readonly Surface[]
  readonly atlasW: number
  readonly atlasH: number
  /** surfaceAt[solid * 6 + face] — номер поверхности или -1. */
  readonly byFace: Int16Array
}

type Draft = Omit<Surface, 'id' | 'ax' | 'ay'>

const draft = (s: Solid, face: Face, origin: Vec3, u: Vec3, v: Vec3, n: Vec3, w: number, h: number): Draft => ({
  solid: s.id,
  face,
  look: s.look,
  origin,
  u,
  v,
  n,
  width: w,
  height: h,
  nu: Math.max(1, Math.round(w / PAINT.cell)),
  nv: Math.max(1, Math.round(h / PAINT.cell)),
  scoring: face === 4 && s.scoreTop,
})

const X = vec(1, 0, 0)
const Y = vec(0, 1, 0)
const Z = vec(0, 0, 1)

const sideDrafts = (s: Solid): readonly Draft[] => {
  if (s.type !== 'box') return []
  const w = s.max.x - s.min.x
  const l = s.max.z - s.min.z
  const h = s.visibleTop - s.min.y
  return [
    draft(s, 0, vec(s.max.x, s.min.y, s.min.z), Z, Y, FACE_NORMALS[0]!, l, h),
    draft(s, 1, vec(s.min.x, s.min.y, s.min.z), Z, Y, FACE_NORMALS[1]!, l, h),
    draft(s, 2, vec(s.min.x, s.min.y, s.max.z), X, Y, FACE_NORMALS[2]!, w, h),
    draft(s, 3, vec(s.min.x, s.min.y, s.min.z), X, Y, FACE_NORMALS[3]!, w, h),
  ]
}

const topDraft = (s: Solid): Draft => {
  const l = s.max.z - s.min.z
  const run = s.max.x - s.min.x
  if (s.type === 'box') {
    return draft(s, 4, vec(s.min.x, s.max.y, s.min.z), X, Z, FACE_NORMALS[4]!, run, l)
  }
  const rise = s.max.y - s.min.y
  const slope = Math.sqrt(run * run + rise * rise)
  const up = s.dir === 'x+'
  const u = vec(run / slope, (up ? rise : -rise) / slope, 0)
  return draft(s, 4, vec(s.min.x, up ? s.min.y : s.max.y, s.min.z), u, Z, rampNormal(s), slope, l)
}

export const cellPoint = (s: Draft | Surface, i: number, j: number, lift = 0): Vec3 => {
  const a = addScaled(s.origin, s.u, ((i + 0.5) * s.width) / s.nu)
  return addScaled(addScaled(a, s.v, ((j + 0.5) * s.height) / s.nv), s.n, lift)
}

/** Поверхность целиком спрятана внутри других тел или за бортом. */
const isHidden = (s: Draft, map: ArenaMap): boolean => {
  const step = 3
  for (let j = 0; j < s.nv; j += step) {
    for (let i = 0; i < s.nu; i += step) {
      const p = cellPoint(s, i, j, 0.06)
      const inside = Math.abs(p.x) <= map.halfX && Math.abs(p.z) <= map.halfZ && p.y > 0
      if (inside && !map.solids.some((o) => o.id !== s.solid && containsPoint(o, p))) return false
    }
  }
  return true
}

/** Раскладка по полкам: высокие вперёд, ширина атласа фиксирована. */
const pack = (drafts: readonly Draft[]): { list: readonly Surface[]; height: number } => {
  const order = drafts.map((d, i) => ({ d, i })).sort((a, b) => b.d.nv - a.d.nv || a.i - b.i)
  const placed = new Map<number, { ax: number; ay: number }>()
  let x = 0
  let y = 0
  let shelf = 0
  for (const { d, i } of order) {
    if (x + d.nu > PAINT.atlasWidth) {
      x = 0
      y += shelf
      shelf = 0
    }
    placed.set(i, { ax: x, ay: y })
    x += d.nu
    shelf = Math.max(shelf, d.nv)
  }
  const list = drafts.map((d, id): Surface => ({ ...d, id, ...placed.get(id)! }))
  return { list, height: y + shelf }
}

export const buildSurfaces = (map: ArenaMap): SurfaceSet => {
  const all = map.solids.flatMap((s) => [topDraft(s), ...sideDrafts(s)])
  const { list, height } = pack(all.filter((d) => !isHidden(d, map)))
  const byFace = new Int16Array(map.solids.length * 6).fill(-1)
  for (const s of list) byFace[s.solid * 6 + s.face] = s.id
  return { list, atlasW: PAINT.atlasWidth, atlasH: Math.ceil(height / 4) * 4, byFace }
}

/** Координаты точки на поверхности в метрах от угла. */
export const project = (s: Surface, p: Vec3): { readonly u: number; readonly v: number; readonly d: number } => {
  const r = sub(p, s.origin)
  return { u: dot(r, s.u), v: dot(r, s.v), d: dot(r, s.n) }
}

export const surfacePoint = (s: Surface, u: number, v: number): Vec3 =>
  addScaled(addScaled(s.origin, s.u, u), s.v, v)

export const surfaceCorners = (s: Surface): readonly [Vec3, Vec3, Vec3, Vec3] => {
  const a = s.origin
  const b = addScaled(a, s.u, s.width)
  const c = addScaled(b, s.v, s.height)
  const d = addScaled(a, scale(s.v, 1), s.height)
  return [a, b, c, d]
}
