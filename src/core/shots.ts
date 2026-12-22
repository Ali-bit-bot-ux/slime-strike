import type { ShotRequest } from './actor'
import type { BodyHit, Pose } from './combat'
import { rayPose } from './combat'
import type { Team } from './config'
import type { ArenaMap } from './map'
import type { Stamp } from './paint'
import { makeStamp } from './paint'
import type { RayHit } from './raycast'
import { raycast } from './raycast'
import { hash01, hash2 } from './rng'
import type { Vec3 } from './vec'
import { addScaled, vec } from './vec'
import { WEAPONS, damageAt, pelletDir } from './weapons'

export interface Target {
  readonly id: number
  readonly pose: Pose
}

/** Чем закончилась дробинка: 0 — улетела, 1 — поверхность, 2 — игрок. */
export type EndKind = 0 | 1 | 2

export interface PelletEnd {
  readonly point: Vec3
  readonly normal: Vec3
  readonly kind: EndKind
}

export interface TargetDamage {
  readonly id: number
  readonly amount: number
  readonly head: boolean
}

export interface ShotOutcome {
  readonly ends: readonly PelletEnd[]
  readonly damage: readonly TargetDamage[]
  readonly stamps: readonly Stamp[]
}

const DOWN = vec(0, -1, 0)
const DRIP_DEPTH = 6

interface Pellet {
  readonly end: PelletEnd
  readonly dist: number
  readonly dir: Vec3
  readonly wall: RayHit | null
  readonly hit: (BodyHit & { readonly id: number }) | null
}

/** Барьер над бортами не виден, поэтому и клякс на нём нет. */
const isVisible = (map: ArenaMap, h: RayHit): boolean => {
  const s = map.solids[h.solid]!
  return s.type !== 'box' || h.point.y <= s.visibleTop
}

const tracePellet = (map: ArenaMap, targets: readonly Target[], o: Vec3, d: Vec3, range: number): Pellet => {
  const wall = raycast(map.solids, o, d, range)
  const limit = wall ? wall.dist : range
  let hit: Pellet['hit'] = null
  for (const t of targets) {
    const h = rayPose(o, d, t.pose, hit ? hit.dist : limit)
    if (h) hit = { ...h, id: t.id }
  }
  if (hit) return { end: { point: hit.point, normal: DOWN, kind: 2 }, dist: hit.dist, dir: d, wall: null, hit }
  if (wall && isVisible(map, wall)) {
    return { end: { point: wall.point, normal: wall.normal, kind: 1 }, dist: wall.dist, dir: d, wall, hit: null }
  }
  return { end: { point: addScaled(o, d, limit), normal: DOWN, kind: 0 }, dist: limit, dir: d, wall: null, hit: null }
}

/** Точка пола под траекторией: краска капает по пути. */
const floorBelow = (map: ArenaMap, p: Vec3): Vec3 | null => {
  const h = raycast(map.solids, p, DOWN, DRIP_DEPTH)
  return h && h.face === 4 ? addScaled(h.point, h.normal, 0.02) : null
}

const impactStamp = (p: Pellet, radius: number, seed: number, team: Team): readonly Stamp[] =>
  p.wall ? [makeStamp(addScaled(p.end.point, p.wall.normal, 0.02), radius, seed, team)] : []

const dripAt = (map: ArenaMap, o: Vec3, p: Pellet, dist: number, r: number, seed: number, team: Team): readonly Stamp[] => {
  if (dist >= p.dist) return []
  const floor = floorBelow(map, addScaled(o, p.dir, dist))
  return floor ? [makeStamp(floor, r, seed, team)] : []
}

const rifleStamps = (map: ArenaMap, o: Vec3, p: Pellet, seed: number, team: Team): readonly Stamp[] => {
  const reach = Math.min(p.dist, 16)
  const drip = 1.4 + hash01(seed, 77) * Math.max(0, reach - 1.4)
  return [
    ...impactStamp(p, WEAPONS[0].paint + hash01(seed, 5) * 0.16, seed, team),
    ...dripAt(map, o, p, drip, 0.5, seed + 1, team),
  ]
}

const shotgunStamps = (map: ArenaMap, o: Vec3, pellets: readonly Pellet[], seed: number, team: Team): readonly Stamp[] => {
  const main = pellets[0]!
  const splash = Math.min(main.dist - 0.3, 3.4)
  return [
    ...pellets.flatMap((p, i) => (p.dist < 15 ? impactStamp(p, WEAPONS[1].paint, seed + i, team) : [])),
    ...dripAt(map, o, main, splash, 1.45, seed + 20, team),
    ...dripAt(map, o, main, splash * 0.5, 0.8, seed + 21, team),
    ...dripAt(map, o, main, 6.2, 0.95, seed + 22, team),
  ]
}

const sniperStamps = (map: ArenaMap, o: Vec3, p: Pellet, seed: number, team: Team): readonly Stamp[] => {
  const out: Stamp[] = [...impactStamp(p, WEAPONS[2].paint, seed, team)]
  for (let d = 1; d < p.dist; d += 0.7) out.push(...dripAt(map, o, p, d, 0.46, seed + Math.round(d * 10), team))
  return out
}

const paintFor = (map: ArenaMap, req: ShotRequest, pellets: readonly Pellet[], seed: number, team: Team): readonly Stamp[] => {
  if (req.weapon === 0) return rifleStamps(map, req.origin, pellets[0]!, seed, team)
  if (req.weapon === 1) return shotgunStamps(map, req.origin, pellets, seed, team)
  return sniperStamps(map, req.origin, pellets[0]!, seed, team)
}

const sumDamage = (req: ShotRequest, pellets: readonly Pellet[]): readonly TargetDamage[] => {
  const byId = new Map<number, TargetDamage>()
  for (const p of pellets) {
    if (!p.hit) continue
    const prev = byId.get(p.hit.id)
    byId.set(p.hit.id, {
      id: p.hit.id,
      amount: (prev?.amount ?? 0) + damageAt(req.weapon, p.hit.dist, p.hit.head),
      head: (prev?.head ?? false) || p.hit.head,
    })
  }
  return [...byId.values()]
}

export const shotSeed = (shooter: number, seq: number): number => hash2(shooter * 7919 + 13, seq) & 0xffff

const trace = (map: ArenaMap, targets: readonly Target[], shooter: number, req: ShotRequest): readonly Pellet[] => {
  const spec = WEAPONS[req.weapon]
  const seed = shotSeed(shooter, req.seq)
  return Array.from({ length: spec.pellets }, (_, i) =>
    tracePellet(map, targets, req.origin, pelletDir(req.dir, req.spread, seed, i), spec.range),
  )
}

/** Полный расчёт выстрела: куда попал, кому навредил и что закрасил. Выполняет создатель комнаты. */
export const resolveShot = (
  map: ArenaMap,
  targets: readonly Target[],
  shooter: number,
  team: Team,
  req: ShotRequest,
): ShotOutcome => {
  const pellets = trace(map, targets, shooter, req)
  return {
    ends: pellets.map((p) => p.end),
    damage: sumDamage(req, pellets),
    stamps: paintFor(map, req, pellets, shotSeed(shooter, req.seq), team),
  }
}

/** Только следы пуль: клиент рисует их сразу, не дожидаясь ответа. */
export const previewShot = (
  map: ArenaMap,
  targets: readonly Target[],
  shooter: number,
  req: ShotRequest,
): readonly PelletEnd[] => trace(map, targets, shooter, req).map((p) => p.end)
