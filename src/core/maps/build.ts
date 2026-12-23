import { BERRY, LIME } from '../config'
import type { ArenaMap, BoxSolid, Look, MapId, RampDir, RampSolid, SpawnPoint, ThroneSpot } from '../map'
import { vec } from '../vec'

/** Кирпичики карт. Карта — это половина команды «Лайм», центр и поворот на 180 градусов. */
type Range = readonly [number, number]
export type SolidDraft = Omit<BoxSolid, 'id'> | Omit<RampSolid, 'id'>

/** Невидимый барьер над бортами: с карты нельзя выпрыгнуть. */
const BARRIER = 40

export const box = (x: Range, y: Range, z: Range, look: Look, scoreTop = false, visibleTop = y[1]): SolidDraft => ({
  type: 'box',
  min: vec(x[0], y[0], z[0]),
  max: vec(x[1], y[1], z[1]),
  look,
  scoreTop,
  visibleTop,
})

export const ramp = (x: Range, y: Range, z: Range, dir: RampDir, look: Look): SolidDraft => ({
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

export interface MapPlan {
  readonly id: MapId
  readonly halfX: number
  readonly halfZ: number
  readonly floor: Look
  readonly wall: Look
  /** Видимая высота бортов. */
  readonly wallHeight: number
  readonly throne: ThroneSpot
  /** Тела, которые сами себе симметричны: мосты и башни в центре. */
  readonly center: readonly SolidDraft[]
  readonly half: readonly SolidDraft[]
  /** Где появляется «Лайм»: x базы и сдвиги по z. */
  readonly base: { readonly x: number; readonly z: readonly number[] }
}

const borders = (p: MapPlan): readonly SolidDraft[] => [
  box([-p.halfX - 1, -p.halfX], [0, BARRIER], [-p.halfZ - 1, p.halfZ + 1], p.wall, false, p.wallHeight),
  box([-p.halfX, p.halfX], [0, BARRIER], [-p.halfZ - 1, -p.halfZ], p.wall, false, p.wallHeight),
]

export const buildMap = (p: MapPlan): ArenaMap => {
  const floor = box([-p.halfX, p.halfX], [-1, 0], [-p.halfZ, p.halfZ], p.floor, true)
  const half = [...borders(p), ...p.half]
  const drafts = [floor, ...p.center, ...half, ...half.map(rotate)]
  const lime = p.base.z.map((z): SpawnPoint => ({ team: LIME, pos: vec(p.base.x, 0, z), yaw: -Math.PI / 2 }))
  const berry = lime.map((s): SpawnPoint => ({
    team: BERRY,
    pos: vec(-s.pos.x, 0, s.pos.z === 0 ? 0 : -s.pos.z),
    yaw: Math.PI / 2,
  }))
  return {
    id: p.id,
    solids: drafts.map((d, id) => ({ ...d, id })),
    spawns: [...lime, ...berry],
    halfX: p.halfX,
    halfZ: p.halfZ,
    throne: p.throne,
  }
}
