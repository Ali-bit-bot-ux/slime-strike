import { isFree } from './collide'
import type { ArenaMap } from './map'
import { inThrone, topAt } from './map'
import type { Vec3 } from './vec'
import { distanceXZ, vec } from './vec'

export type LinkKind = 'walk' | 'jump' | 'drop'

export interface NavLink {
  readonly to: number
  readonly cost: number
  readonly kind: LinkKind
}

export interface NavNode {
  readonly id: number
  readonly pos: Vec3
  readonly solid: number
  readonly links: readonly NavLink[]
}

export interface NavGraph {
  readonly nodes: readonly NavNode[]
}

const BODY = 0.34
const HEAD = 1.6
const WALK_UP = 0.5
const JUMP_UP = 1.12
const DROP = 3.4
/** Выше только невидимый барьер над бортами. */
const HIGHEST = 20

interface Spot {
  readonly id: number
  readonly pos: Vec3
  readonly solid: number
}

const findSpots = (map: ArenaMap): readonly Spot[] => {
  const spots: Spot[] = []
  for (let x = -map.halfX + 0.5; x < map.halfX; x++) {
    for (let z = -map.halfZ + 0.5; z < map.halfZ; z++) {
      for (const s of map.solids) {
        if (x < s.min.x || x > s.max.x || z < s.min.z || z > s.max.z) continue
        const pos = vec(x, topAt(s, x), z)
        const lift = s.type === 'ramp' ? 0.3 : 0.02
        if (pos.y < HIGHEST && isFree(map, { ...pos, y: pos.y + lift }, BODY, HEAD)) {
          spots.push({ id: spots.length, pos, solid: s.id })
        }
      }
    }
  }
  return spots
}

const linkBetween = (map: ArenaMap, a: Spot, b: Spot): NavLink | null => {
  const dy = b.pos.y - a.pos.y
  if (dy > JUMP_UP || dy < -DROP) return null
  const kind: LinkKind = dy > WALK_UP ? 'jump' : dy < -WALK_UP ? 'drop' : 'walk'
  const y = Math.max(a.pos.y, b.pos.y) + (kind === 'walk' ? 0.45 : 0.05)
  for (const k of [0.25, 0.5, 0.75]) {
    const mid = vec(a.pos.x + (b.pos.x - a.pos.x) * k, y, a.pos.z + (b.pos.z - a.pos.z) * k)
    if (!isFree(map, mid, BODY, kind === 'walk' ? 1.2 : HEAD)) return null
  }
  const len = distanceXZ(a.pos, b.pos)
  const extra = kind === 'jump' ? 2.5 : kind === 'drop' ? 0.8 : 0
  return { to: b.id, cost: len + extra, kind }
}

/** Строит граф проходов по карте сам: точки через метр на каждом ярусе. */
export const buildNav = (map: ArenaMap): NavGraph => {
  const spots = findSpots(map)
  const cols = new Map<string, Spot[]>()
  for (const s of spots) {
    const key = `${s.pos.x}:${s.pos.z}`
    cols.set(key, [...(cols.get(key) ?? []), s])
  }
  const all = spots.map((s): NavNode => {
    const links: NavLink[] = []
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        if (dx === 0 && dz === 0) continue
        for (const t of cols.get(`${s.pos.x + dx}:${s.pos.z + dz}`) ?? []) {
          const link = linkBetween(map, s, t)
          if (link) links.push(link)
        }
      }
    }
    return { ...s, links }
  })
  return { nodes: keepReachable(all, map) }
}

/** Все точки, куда можно дойти из from по заданным рёбрам. */
const flood = (from: number, next: readonly (readonly number[])[]): ReadonlySet<number> => {
  const seen = new Set([from])
  // Множество пополняется во время обхода: это и есть очередь.
  for (const at of seen) for (const to of next[at]!) seen.add(to)
  return seen
}

/** Оставляет места, куда можно дойти с базы и вернуться: верхушки укрытий боту не цель. */
const keepReachable = (all: readonly NavNode[], map: ArenaMap): readonly NavNode[] => {
  const base = nearestNode({ nodes: all }, map.spawns[0]!.pos)
  const out = all.map((n) => n.links.map((l) => l.to))
  const back: number[][] = all.map(() => [])
  out.forEach((list, from) => list.forEach((to) => back[to]!.push(from)))
  const there = flood(base, out)
  const home = flood(base, back)
  const kept = all.filter((n) => there.has(n.id) && home.has(n.id))
  const fresh = new Map(kept.map((n, i) => [n.id, i]))
  return kept.map((n, id) => ({
    ...n,
    id,
    links: n.links.flatMap((l) => (fresh.has(l.to) ? [{ ...l, to: fresh.get(l.to)! }] : [])),
  }))
}

/** Места, где краска под ногами идёт в счёт трона. Верх укрытий не считается. */
export const throneSeats = (nav: NavGraph, map: ArenaMap): readonly NavNode[] =>
  nav.nodes.filter((n) => inThrone(map.throne, n.pos) && map.solids[n.solid]!.scoreTop)

const graphs = new WeakMap<ArenaMap, NavGraph>()
/** Граф строится долго, поэтому один на карту. */
export const getNav = (map: ArenaMap): NavGraph => {
  const hit = graphs.get(map)
  if (hit) return hit
  const made = buildNav(map)
  graphs.set(map, made)
  return made
}

export const nearestNode = (nav: NavGraph, p: Vec3): number => {
  let best = 0
  let bestD = Infinity
  for (const n of nav.nodes) {
    const d = distanceXZ(n.pos, p) + Math.abs(n.pos.y - p.y) * 2.5
    if (d < bestD) {
      bestD = d
      best = n.id
    }
  }
  return best
}

/** Двоичная куча по приоритету: нужна только поиску пути. */
class Heap {
  private readonly ids: number[] = []
  private readonly keys: number[] = []

  get size(): number {
    return this.ids.length
  }

  push(id: number, key: number): void {
    let i = this.ids.length
    this.ids.push(id)
    this.keys.push(key)
    while (i > 0) {
      const up = (i - 1) >> 1
      if (this.keys[up]! <= this.keys[i]!) break
      this.swap(i, up)
      i = up
    }
  }

  pop(): number {
    const top = this.ids[0]!
    const id = this.ids.pop()!
    const key = this.keys.pop()!
    if (this.ids.length > 0) {
      this.ids[0] = id
      this.keys[0] = key
      this.sink(0)
    }
    return top
  }

  private sink(start: number): void {
    let i = start
    for (;;) {
      const l = i * 2 + 1
      const r = l + 1
      let m = i
      if (l < this.ids.length && this.keys[l]! < this.keys[m]!) m = l
      if (r < this.ids.length && this.keys[r]! < this.keys[m]!) m = r
      if (m === i) return
      this.swap(i, m)
      i = m
    }
  }

  private swap(a: number, b: number): void {
    const id = this.ids[a]!
    const key = this.keys[a]!
    this.ids[a] = this.ids[b]!
    this.keys[a] = this.keys[b]!
    this.ids[b] = id
    this.keys[b] = key
  }
}

/** Путь A*. Пустой список — дороги нет. */
export const findPath = (nav: NavGraph, from: number, to: number): readonly number[] => {
  const n = nav.nodes.length
  const cost = new Float64Array(n).fill(Infinity)
  const prev = new Int32Array(n).fill(-1)
  const goal = nav.nodes[to]!.pos
  const open = new Heap()
  cost[from] = 0
  open.push(from, 0)
  while (open.size > 0) {
    const at = open.pop()
    if (at === to) break
    for (const l of nav.nodes[at]!.links) {
      const c = cost[at]! + l.cost
      if (c >= cost[l.to]! - 1e-9) continue
      cost[l.to] = c
      prev[l.to] = at
      open.push(l.to, c + distanceXZ(nav.nodes[l.to]!.pos, goal))
    }
  }
  if (cost[to] === Infinity) return []
  const path: number[] = []
  for (let at = to; at !== -1; at = prev[at]!) path.push(at)
  return path.reverse()
}
