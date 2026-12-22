import type { Team } from './config'
import { BERRY, LIME } from './config'
import type { Vec3 } from './vec'
import { vec } from './vec'

/** Внешний вид поверхности. Арена стоит на кухонном столе, поэтому всё съедобное. */
export type Look = 'cloth' | 'wafer' | 'choco' | 'sugar' | 'board' | 'cookie'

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

export interface ArenaMap {
  readonly solids: readonly Solid[]
  readonly spawns: readonly SpawnPoint[]
  readonly halfX: number
  readonly halfZ: number
}

export const ARENA = { halfX: 22, halfZ: 15, wallHeight: 4, barrier: 40, deck: 3 } as const

type Range = readonly [number, number]
type SolidDraft = Omit<BoxSolid, 'id'> | Omit<RampSolid, 'id'>

const box = (x: Range, y: Range, z: Range, look: Look, scoreTop = false, visibleTop = y[1]): SolidDraft => ({
  type: 'box',
  min: vec(x[0], y[0], z[0]),
  max: vec(x[1], y[1], z[1]),
  look,
  scoreTop,
  visibleTop,
})

const ramp = (x: Range, y: Range, z: Range, dir: RampDir, look: Look): SolidDraft => ({
  type: 'ramp',
  min: vec(x[0], y[0], z[0]),
  max: vec(x[1], y[1], z[1]),
  look,
  scoreTop: true,
  dir,
})

/** Поворот на 180° вокруг центра: так вторая половина честно повторяет первую. */
const rotate = (s: SolidDraft): SolidDraft => {
  const min = vec(-s.max.x, s.min.y, -s.max.z)
  const max = vec(-s.min.x, s.max.y, -s.min.z)
  if (s.type === 'box') return { ...s, min, max }
  return { ...s, min, max, dir: s.dir === 'x+' ? 'x-' : 'x+' }
}

const { halfX: HX, halfZ: HZ, wallHeight: WH, barrier: BR, deck: DK } = ARENA

/** Половина команды «Лайм». Вторая половина получается поворотом. */
const HALF: readonly SolidDraft[] = [
  // Внешние борта.
  box([-HX - 1, -HX], [0, BR], [-HZ - 1, HZ + 1], 'wafer', false, WH),
  box([-HX, HX], [0, BR], [-HZ - 1, -HZ], 'wafer', false, WH),
  // Щит перед базой.
  box([-16.5, -15.5], [0, 2.4], [-3.5, 3.5], 'choco'),
  // Балкон второго уровня и пологий подъём к нему.
  box([-5, 5], [0, DK], [-HZ, -10], 'choco', true),
  ramp([-12.5, -5], [0, DK], [-HZ, -12], 'x+', 'board'),
  // Сахарные ступени ко второму балкону: короче, но нужно прыгать.
  box([-7.2, -5], [0, 2], [12.2, HZ], 'sugar', true),
  box([-9.4, -7.2], [0, 1], [12.2, HZ], 'sugar', true),
  // Перегородка обхода.
  box([-11.5, -5.5], [0, 2], [-6.6, -5.6], 'cookie'),
  // Укрытия.
  box([-6.6, -5.6], [0, 1.25], [-1.9, 1.9], 'cookie'),
  box([-11.6, -9.4], [0, 1.5], [5, 7.2], 'sugar'),
  box([-14.2, -12.8], [0, 1.1], [-10.4, -8.2], 'sugar'),
  // Опора моста и укрытия на верхнем ярусе.
  box([-0.7, 0.7], [0, DK - 0.5], [-6, -4.6], 'choco'),
  box([-1.75, -0.45], [DK, DK + 1.05], [-3.6, -2.9], 'sugar'),
  box([-4.4, -2.6], [DK, DK + 1.05], [-10.9, -10.2], 'cookie'),
]

const CENTER: readonly SolidDraft[] = [
  // Пол-скатерть.
  box([-HX, HX], [-1, 0], [-HZ, HZ], 'cloth', true),
  // Мост через центр, под ним можно пройти.
  box([-1.75, 1.75], [DK - 0.5, DK], [-10, 10], 'board', true),
]

const SPAWNS_LIME: readonly SpawnPoint[] = [
  { team: LIME, pos: vec(-19.5, 0, 0), yaw: -Math.PI / 2 },
  { team: LIME, pos: vec(-19.5, 0, -5), yaw: -Math.PI / 2 },
  { team: LIME, pos: vec(-19.5, 0, 5), yaw: -Math.PI / 2 },
]

export const createArena = (): ArenaMap => {
  const drafts = [...CENTER, ...HALF, ...HALF.map(rotate)]
  const berrySpawns = SPAWNS_LIME.map((s): SpawnPoint => ({
    team: BERRY,
    pos: vec(-s.pos.x, s.pos.y, s.pos.z === 0 ? 0 : -s.pos.z),
    yaw: Math.PI / 2,
  }))
  return {
    solids: drafts.map((d, id) => ({ ...d, id })),
    spawns: [...SPAWNS_LIME, ...berrySpawns],
    halfX: HX,
    halfZ: HZ,
  }
}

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
