import type { Team } from './config'
import type { Vec3 } from './vec'

/** Внешний вид поверхности. Всё вокруг съедобное или с кухни. */
export type Look =
  | 'cloth'
  | 'wafer'
  | 'choco'
  | 'sugar'
  | 'board'
  | 'cookie'
  | 'cream'
  | 'sponge'
  | 'frost'
  | 'cheese'
  | 'glass'

export type MapId = 'tray' | 'cake' | 'fridge'

interface SolidBase {
  readonly id: number
  readonly min: Vec3
  readonly max: Vec3
  readonly look: Look
  /** Верх засчитывается как пол при подсчёте площади. */
  readonly scoreTop: boolean
}

export interface BoxSolid extends SolidBase {
  readonly type: 'box'
  /** Выше этой высоты стену не видно и не покрасить (внешний барьер). */
  readonly visibleTop: number
}

export type RampDir = 'x+' | 'x-'

/** Клин: высота растёт от min.y до max.y вдоль dir. */
export interface RampSolid extends SolidBase {
  readonly type: 'ramp'
  readonly dir: RampDir
}

export type Solid = BoxSolid | RampSolid

export interface SpawnPoint {
  readonly team: Team
  readonly pos: Vec3
  readonly yaw: number
}

/** Место трона: прямоугольник вокруг центра карты. В счёт идёт весь пол внутри, на любом ярусе. */
export interface ThroneSpot {
  readonly halfX: number
  readonly halfZ: number
  /** На какой высоте парит корона: она видна издалека и ни во что не упирается. */
  readonly crown: number
}

export interface ArenaMap {
  readonly id: MapId
  readonly solids: readonly Solid[]
  readonly spawns: readonly SpawnPoint[]
  readonly halfX: number
  readonly halfZ: number
  readonly throne: ThroneSpot
}

/** Граница не входит: на ней может стоять стена торта, чей верх трону не принадлежит. */
export const inThrone = (t: ThroneSpot, p: Vec3): boolean => Math.abs(p.x) < t.halfX && Math.abs(p.z) < t.halfZ

/** Высота клина в точке по оси подъёма. */
export const rampHeight = (r: RampSolid, x: number): number => {
  const t = (x - r.min.x) / (r.max.x - r.min.x)
  const k = r.dir === 'x+' ? t : 1 - t
  return r.min.y + (r.max.y - r.min.y) * Math.min(1, Math.max(0, k))
}

/** Высота верхней грани твёрдого тела в точке. */
export const topAt = (s: Solid, x: number): number => (s.type === 'box' ? s.max.y : rampHeight(s, x))

export const containsPoint = (s: Solid, p: Vec3): boolean =>
  p.x > s.min.x && p.x < s.max.x && p.z > s.min.z && p.z < s.max.z && p.y > s.min.y && p.y < topAt(s, p.x)
