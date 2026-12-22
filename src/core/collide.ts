import { PLAYER } from './config'
import type { ArenaMap, RampSolid, Solid } from './map'
import { rampHeight } from './map'
import type { Face } from './raycast'
import type { Vec3 } from './vec'
import { vec } from './vec'

const EPS = 0.001

export interface WallContact {
  readonly solid: number
  readonly face: Face
}

export interface CollideResult {
  readonly pos: Vec3
  readonly vel: Vec3
  readonly grounded: boolean
  readonly ground: number
  readonly walls: readonly WallContact[]
}

const overlapsXZ = (s: Solid, x: number, z: number, half: number): boolean =>
  x + half > s.min.x && x - half < s.max.x && z + half > s.min.z && z - half < s.max.z

/** Наибольшая высота тела под квадратом игрока. */
const topUnder = (s: Solid, x: number, half: number): number => {
  if (s.type === 'box') return s.max.y
  const r: RampSolid = s
  return Math.max(rampHeight(r, Math.max(r.min.x, x - half)), rampHeight(r, Math.min(r.max.x, x + half)))
}

export const isFree = (map: ArenaMap, p: Vec3, half: number, height: number): boolean =>
  !map.solids.some(
    (s) => overlapsXZ(s, p.x, p.z, half) && p.y + height > s.min.y + EPS && p.y < topUnder(s, p.x, half) - EPS,
  )

interface AxisMove {
  readonly pos: Vec3
  readonly wall: WallContact | null
}

/** Сдвиг по одной горизонтальной оси: упираемся в стены, невысокие ступени перешагиваем. */
const moveAxis = (map: ArenaMap, pos: Vec3, axis: 'x' | 'z', delta: number, height: number, step: number): AxisMove => {
  if (delta === 0) return { pos, wall: null }
  const half = PLAYER.half
  const positive = delta > 0
  let at = pos[axis] + delta
  let wall: WallContact | null = null
  for (const s of map.solids) {
    const x = axis === 'x' ? at : pos.x
    const z = axis === 'z' ? at : pos.z
    if (!overlapsXZ(s, x, z, half)) continue
    const top = topUnder(s, x, half)
    if (pos.y >= top - EPS || pos.y + height <= s.min.y + EPS || top - pos.y <= step) continue
    const face: Face = axis === 'x' ? (positive ? 1 : 0) : positive ? 3 : 2
    const edge = positive ? s.min[axis] - half - EPS : s.max[axis] + half + EPS
    // Внутрь клина с высокой стороны не выталкиваем: просто не пускаем дальше.
    const behind = positive ? edge < pos[axis] - EPS * 2 : edge > pos[axis] + EPS * 2
    at = behind ? pos[axis] : edge
    wall = { solid: s.id, face }
  }
  const moved: Vec3 = axis === 'x' ? { ...pos, x: at } : { ...pos, z: at }
  const raised = supportHeight(map, moved, step)
  if (raised === null || raised.y <= pos.y) return { pos: moved, wall }
  const up = { ...moved, y: raised.y }
  return isFree(map, up, half, height) ? { pos: up, wall } : { pos, wall }
}

interface Support {
  readonly y: number
  readonly solid: number
}

/** Самая высокая опора, до которой можно дотянуться шагом вверх. */
const supportHeight = (map: ArenaMap, p: Vec3, step: number, below = 0): Support | null => {
  let best: Support | null = null
  for (const s of map.solids) {
    if (!overlapsXZ(s, p.x, p.z, PLAYER.half)) continue
    const top = topUnder(s, p.x, PLAYER.half)
    if (top > p.y + step + EPS || top < p.y - below) continue
    if (!best || top > best.y) best = { y: top, solid: s.id }
  }
  return best
}

/** Опора прямо под ногами: так создатель комнаты сам определяет, на чём стоит игрок по сети. */
export const groundUnder = (map: ArenaMap, p: Vec3): number => supportHeight(map, p, 0.08, 0.08)?.solid ?? -1

const ceilingAbove = (map: ArenaMap, p: Vec3, height: number, dy: number): number | null => {
  let best: number | null = null
  for (const s of map.solids) {
    if (!overlapsXZ(s, p.x, p.z, PLAYER.half)) continue
    const under = s.min.y - height
    if (p.y <= under + EPS && p.y + dy > under && (best === null || under < best)) best = under
  }
  return best
}

/** Полный шаг перемещения тела за dt. */
export const moveBody = (
  map: ArenaMap,
  pos: Vec3,
  vel: Vec3,
  dt: number,
  height: number,
  wasGrounded: boolean,
): CollideResult => {
  const step = wasGrounded ? PLAYER.stepGround : PLAYER.stepAir
  const mx = moveAxis(map, pos, 'x', vel.x * dt, height, step)
  const mz = moveAxis(map, mx.pos, 'z', vel.z * dt, height, step)
  const walls = [mx.wall, mz.wall].filter((w): w is WallContact => w !== null)
  const vx = mx.wall ? 0 : vel.x
  const vz = mz.wall ? 0 : vel.z
  const p = mz.pos
  const dy = vel.y * dt
  if (vel.y > 0) {
    const roof = ceilingAbove(map, p, height, dy)
    const y = roof ?? p.y + dy
    return { pos: { ...p, y }, vel: vec(vx, roof === null ? vel.y : 0, vz), grounded: false, ground: -1, walls }
  }
  // Прилипание к полу: на спусках и ступенях игрок не «прыгает».
  const below = wasGrounded ? Math.max(PLAYER.stepGround, -dy) : -dy
  const support = supportHeight(map, p, 0.06, below)
  if (support) {
    return { pos: { ...p, y: support.y }, vel: vec(vx, 0, vz), grounded: true, ground: support.solid, walls }
  }
  return { pos: { ...p, y: p.y + dy }, vel: vec(vx, vel.y, vz), grounded: false, ground: -1, walls }
}

/** Опускает игрока, если при выходе из слизи голова упёрлась в мост. */
export const fitUnderCeiling = (map: ArenaMap, pos: Vec3, height: number): Vec3 => {
  let y = pos.y
  for (const s of map.solids) {
    if (!overlapsXZ(s, pos.x, pos.z, PLAYER.half)) continue
    if (pos.y < s.min.y && y + height > s.min.y) y = s.min.y - height
  }
  return y === pos.y ? pos : { ...pos, y: Math.max(0, y) }
}
