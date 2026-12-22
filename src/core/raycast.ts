import type { RampSolid, Solid } from './map'
import type { Vec3 } from './vec'
import { addScaled, dot, vec } from './vec'

/** Номера граней: 0 +X, 1 -X, 2 +Z, 3 -Z, 4 верх, 5 низ. */
export type Face = 0 | 1 | 2 | 3 | 4 | 5
export const FACE_NORMALS: readonly Vec3[] = [
  vec(1, 0, 0),
  vec(-1, 0, 0),
  vec(0, 0, 1),
  vec(0, 0, -1),
  vec(0, 1, 0),
  vec(0, -1, 0),
]

export interface RayHit {
  readonly dist: number
  readonly point: Vec3
  readonly normal: Vec3
  readonly solid: number
  readonly face: Face
}

interface Plane {
  readonly n: Vec3
  readonly d: number
  readonly face: Face
}

export const rampNormal = (r: RampSolid): Vec3 => {
  const run = r.max.x - r.min.x
  const rise = r.max.y - r.min.y
  const len = Math.sqrt(run * run + rise * rise)
  return vec((r.dir === 'x+' ? -rise : rise) / len, run / len, 0)
}

const boxPlanes = (s: Solid): readonly Plane[] => [
  { n: FACE_NORMALS[0]!, d: s.max.x, face: 0 },
  { n: FACE_NORMALS[1]!, d: -s.min.x, face: 1 },
  { n: FACE_NORMALS[2]!, d: s.max.z, face: 2 },
  { n: FACE_NORMALS[3]!, d: -s.min.z, face: 3 },
  { n: FACE_NORMALS[4]!, d: s.max.y, face: 4 },
  { n: FACE_NORMALS[5]!, d: -s.min.y, face: 5 },
]

const planesOf = (s: Solid): readonly Plane[] => {
  const base = boxPlanes(s)
  if (s.type === 'box') return base
  const n = rampNormal(s)
  const low = vec(s.dir === 'x+' ? s.min.x : s.max.x, s.min.y, s.min.z)
  return base.map((p) => (p.face === 4 ? { n, d: dot(n, low), face: 4 as Face } : p))
}

const planeCache = new WeakMap<Solid, readonly Plane[]>()
const cachedPlanes = (s: Solid): readonly Plane[] => {
  const hit = planeCache.get(s)
  if (hit) return hit
  const made = planesOf(s)
  planeCache.set(s, made)
  return made
}

/** Пересечение луча с выпуклым телом отсечением по плоскостям. */
const raySolid = (s: Solid, o: Vec3, d: Vec3, maxDist: number): { t: number; plane: Plane } | null => {
  let tIn = -Infinity
  let tOut = maxDist
  let enter: Plane | null = null
  for (const p of cachedPlanes(s)) {
    const denom = dot(p.n, d)
    const gap = p.d - dot(p.n, o)
    if (Math.abs(denom) < 1e-9) {
      if (gap < 0) return null
      continue
    }
    const t = gap / denom
    if (denom < 0) {
      if (t > tIn) {
        tIn = t
        enter = p
      }
    } else if (t < tOut) {
      tOut = t
    }
    if (tIn > tOut) return null
  }
  return enter && tIn >= 0 && tIn <= maxDist ? { t: tIn, plane: enter } : null
}

/** Ближайшее попадание луча в карту. Невидимая часть бортов — тоже преграда, но покрасить её нельзя. */
export const raycast = (solids: readonly Solid[], o: Vec3, d: Vec3, maxDist: number): RayHit | null => {
  let best: { t: number; plane: Plane; id: number } | null = null
  for (const s of solids) {
    const hit = raySolid(s, o, d, best ? best.t : maxDist)
    if (hit && (!best || hit.t < best.t)) best = { ...hit, id: s.id }
  }
  if (!best) return null
  return {
    dist: best.t,
    point: addScaled(o, d, best.t),
    normal: best.plane.n,
    solid: best.id,
    face: best.plane.face,
  }
}

export const hasLineOfSight = (solids: readonly Solid[], a: Vec3, b: Vec3): boolean => {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const dz = b.z - a.z
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz)
  if (len < 1e-6) return true
  const dir = vec(dx / len, dy / len, dz / len)
  return !solids.some((s) => raySolid(s, a, dir, len - 0.02) !== null)
}
