import type { Actor, PlayerInput } from './actor'
import { IDLE_INPUT, eyeOf } from './actor'
import { centerOf } from './combat'
import type { NavGraph, NavNode } from './nav'
import { findPath, nearestNode } from './nav'
import { isSubmerged } from './movement'
import { hasLineOfSight } from './raycast'
import type { Rng } from './rng'
import type { Vec3 } from './vec'
import { add, approach, clamp, distance, distanceXZ, pitchTo, scale, vec, wrapAngle, yawTo } from './vec'
import type { WeaponId } from './weapons'
import { WEAPONS } from './weapons'
import type { World } from './world'

export type Difficulty = 'easy' | 'normal' | 'hard'

export interface BotSkill {
  readonly reaction: number
  readonly turnSpeed: number
  /** Ошибка прицела в метрах на расстоянии цели. */
  readonly wobble: number
  readonly sight: number
  readonly headShare: number
}

export const SKILLS: Readonly<Record<Difficulty, BotSkill>> = {
  easy: { reaction: 0.9, turnSpeed: 3, wobble: 1.15, sight: 16, headShare: 0 },
  normal: { reaction: 0.5, turnSpeed: 4.6, wobble: 0.74, sight: 21, headShare: 0.08 },
  hard: { reaction: 0.24, turnSpeed: 8.5, wobble: 0.32, sight: 30, headShare: 0.3 },
}

const THINK_EVERY = 0.12
/** Сколько мест бот обдумывает, выбирая цель. */
const CHOICES = 16
/** Насколько далеко от выстрела бот ищет стрелка и как долго помнит звук. */
const HEARING = { radius: 8, memory: 4 } as const
const RANGES: readonly (readonly [number, number])[] = [[6, 14], [1.5, 5], [12, 24]]

interface Memory {
  readonly path: readonly number[]
  readonly step: number
  readonly goal: number
  readonly target: number
  readonly seenFor: number
  readonly thinkLeft: number
  readonly repathLeft: number
  readonly strafe: number
  readonly strafeLeft: number
  readonly stuckFor: number
  readonly lastPos: Vec3
  readonly wobble: Vec3
  readonly aimHead: boolean
  readonly paintAim: Vec3 | null
  readonly hide: boolean
  readonly weapon: WeaponId
  readonly swapLeft: number
}

const freshMemory = (weapon: WeaponId): Memory => ({
  path: [],
  step: 0,
  goal: -1,
  target: -1,
  seenFor: 0,
  thinkLeft: 0,
  repathLeft: 0,
  strafe: 1,
  strafeLeft: 0,
  stuckFor: 0,
  lastPos: vec(0, 0, 0),
  wobble: vec(0, 0, 0),
  aimHead: false,
  paintAim: null,
  hide: false,
  weapon,
  swapLeft: 12,
})

/** Мозг бота. На выходе те же кнопки, что у человека: никаких поблажек. */
export class BotBrain {
  private mem: Memory
  private readonly nav: NavGraph
  /** Места на троне. */
  private readonly seats: readonly NavNode[]
  private readonly seatIds: ReadonlySet<number>
  private readonly skill: BotSkill
  private readonly rng: Rng

  constructor(nav: NavGraph, seats: readonly NavNode[], skill: BotSkill, weapon: WeaponId, rng: Rng) {
    this.nav = nav
    this.seats = seats
    this.seatIds = new Set(seats.map((s) => s.id))
    this.skill = skill
    this.rng = rng
    this.mem = freshMemory(weapon)
  }

  /** Куда бот идёт: напарники выбирают другие места. */
  get goal(): number {
    return this.mem.goal
  }

  think(world: World, me: Actor, dt: number, taken: readonly number[]): PlayerInput {
    if (!me.alive) {
      this.mem = freshMemory(this.mem.weapon)
      return { ...IDLE_INPUT, weapon: this.mem.weapon }
    }
    this.tick(dt, me)
    if (this.mem.thinkLeft <= 0) this.perceive(world, me)
    if (this.mem.repathLeft <= 0 || this.mem.step >= this.mem.path.length) this.plan(world, me, taken)
    const target = this.mem.target >= 0 ? world.actor(this.mem.target) : undefined
    const inp = target?.alive ? this.fight(me, target, dt) : this.roam(world, me, dt)
    return this.unstick(me, inp)
  }

  private tick(dt: number, me: Actor): void {
    const m = this.mem
    const moved = distanceXZ(m.lastPos, me.move.pos)
    const strafeOver = m.strafeLeft <= 0
    this.mem = {
      ...m,
      thinkLeft: m.thinkLeft - dt,
      repathLeft: m.repathLeft - dt,
      strafeLeft: strafeOver ? 0.35 + this.rng() * 0.8 : m.strafeLeft - dt,
      strafe: strafeOver ? (this.rng() < 0.5 ? -1 : 1) : m.strafe,
      seenFor: m.target >= 0 ? m.seenFor + dt : 0,
      stuckFor: moved < 0.6 * dt ? m.stuckFor + dt : 0,
      lastPos: me.move.pos,
      swapLeft: m.swapLeft - dt,
    }
  }

  /** Видит только то, что не закрыто стеной и не спряталось в краске. */
  private canSee(world: World, me: Actor, other: Actor): boolean {
    const eye = eyeOf(me.move)
    const c = centerOf(other.move.pos, other.move.form)
    const d = distance(eye, c)
    if (d > this.skill.sight || (isSubmerged(other.move) && d > 2.2)) return false
    const off = Math.abs(wrapAngle(yawTo(eye, c) - me.yaw))
    if (off > 1.35 && me.sinceHurt > 1 && d > 5) return false
    return hasLineOfSight(world.map.solids, eye, c)
  }

  private perceive(world: World, me: Actor): void {
    const seen = world.actors
      .filter((o) => o.alive && o.team !== me.team && this.canSee(world, me, o))
      .sort((a, b) => distance(a.move.pos, me.move.pos) - distance(b.move.pos, me.move.pos))
    const keep = seen.find((o) => o.id === this.mem.target)
    const next = keep ?? seen[0]
    const w = this.skill.wobble
    const rand = () => (this.rng() - 0.5) * 2 * w
    const low = me.weapon.mag[me.weapon.current] < 1 && me.weapon.reserve[me.weapon.current] < 1
    this.mem = {
      ...this.mem,
      thinkLeft: THINK_EVERY * (0.8 + this.rng() * 0.5),
      target: next ? next.id : -1,
      seenFor: next && next.id === this.mem.target ? this.mem.seenFor : 0,
      wobble: this.rng() < 0.35 ? vec(rand(), rand() * 0.6, rand()) : this.mem.wobble,
      aimHead: this.rng() < 0.2 ? this.rng() < this.skill.headShare : this.mem.aimHead,
      paintAim: next ? null : this.findPaintSpot(world, me),
      hide: low || (me.hp < 38 && this.rng() < 0.7) || (this.mem.hide && me.hp < 80),
    }
    this.maybeSwap(me)
  }

  /** Иногда меняет оружие, чтобы матч не был однообразным. */
  private maybeSwap(me: Actor): void {
    if (this.mem.swapLeft > 0 || this.mem.target >= 0 || me.weapon.reloadLeft > 0) return
    const roll = this.rng()
    const weapon: WeaponId = roll < 0.55 ? 0 : roll < 0.85 ? 1 : 2
    this.mem = { ...this.mem, weapon, swapLeft: 14 + this.rng() * 16 }
  }

  /** Ближайшее незакрашенное место впереди. */
  private findPaintSpot(world: World, me: Actor): Vec3 | null {
    if (me.move.ground < 0) return this.mem.paintAim
    const reach = me.weapon.current === 1 ? 4 : 6.5
    let best: Vec3 | null = null
    let bestScore = 0.25
    for (let i = 0; i < 9; i++) {
      const a = me.yaw + (this.rng() - 0.5) * 2.6
      const r = 1.8 + this.rng() * reach
      const p = add(me.move.pos, vec(-Math.sin(a) * r, 0, -Math.cos(a) * r))
      const need = world.paint.ratioAround(me.move.ground, p, 1, me.team)
      const score = need - r * 0.03
      if (score > bestScore && hasLineOfSight(world.map.solids, eyeOf(me.move), add(p, vec(0, 0.1, 0)))) {
        bestScore = score
        best = p
      }
    }
    return best
  }

  /** На троне команда из трёх отпускает одного бродить: иначе вся карта достанется соперникам. */
  private guards(world: World, me: Actor): boolean {
    if (world.mode !== 'throne') return false
    const team = world.actors.filter((a) => a.team === me.team)
    const bots = team.filter((a) => a.control === 'bot')
    // Номера ботов после входов и выходов идут не подряд, поэтому бродит просто самый младший.
    return !(team.length >= 3 && bots.length >= 2 && bots.every((b) => b.id >= me.id))
  }

  /** Насколько близко от места недавно стреляли соперники. Боты слышат, но сквозь стены не видят. */
  private noiseNear(world: World, me: Actor, p: Vec3): number {
    const near = world.actors.some((o) => {
      const heard = o.team === me.team ? null : world.noiseOf(o.id)
      return heard !== null && world.time - heard.time < HEARING.memory && distanceXZ(heard.pos, p) < HEARING.radius
    })
    return near ? 1 : 0
  }

  /** Чем место полезно: в каждом режиме бот ценит своё. */
  private worth(world: World, me: Actor, n: NavNode, guard: boolean): number {
    const need = world.paint.ratioAround(n.solid, n.pos, 1.5, me.team)
    const way = distanceXZ(n.pos, me.move.pos)
    if (world.mode === 'brawl') return need * 0.8 - way * 0.03 + this.noiseNear(world, me, n.pos) * 1.1
    return need * 1.6 - way * 0.045 + (guard && this.seatIds.has(n.id) ? 1.3 : 0)
  }

  /** Выбирает, куда идти: где нужнее, ближе и подальше от целей напарников. */
  private plan(world: World, me: Actor, taken: readonly number[]): void {
    const nodes = this.nav.nodes
    const guard = this.guards(world, me)
    let goal = -1
    let best = -Infinity
    for (let i = 0; i < CHOICES; i++) {
      const from = guard && i % 2 === 0 ? this.seats : nodes
      const n = from[Math.floor(this.rng() * from.length)]!
      const gap = from === this.seats ? 2.5 : 7
      const crowd = taken.some((t) => t >= 0 && distanceXZ(nodes[t]!.pos, n.pos) < gap) ? 0.6 : 0
      const score = this.worth(world, me, n, guard) - crowd + this.rng() * 0.3
      if (score > best) {
        best = score
        goal = n.id
      }
    }
    const path = findPath(this.nav, nearestNode(this.nav, me.move.pos), goal)
    this.mem = { ...this.mem, goal, path, step: Math.min(1, path.length), repathLeft: 5 + this.rng() * 3 }
  }

  private nextPoint(me: Actor): { readonly point: Vec3; readonly jump: boolean } | null {
    const { path } = this.mem
    let step = this.mem.step
    while (step < path.length) {
      const n = this.nav.nodes[path[step]!]!
      if (distanceXZ(n.pos, me.move.pos) > 0.55 || Math.abs(n.pos.y - me.move.pos.y) > 1.3) break
      step++
    }
    this.mem = { ...this.mem, step }
    const node = this.nav.nodes[path[step] ?? -1]
    if (!node) return null
    const rise = node.pos.y - me.move.pos.y
    return { point: node.pos, jump: rise > 0.45 && distanceXZ(node.pos, me.move.pos) < 1.5 }
  }

  private steer(me: Actor, to: Vec3, yaw: number): { readonly forward: number; readonly strafe: number } {
    const a = wrapAngle(yawTo(me.move.pos, to) - yaw)
    return { forward: Math.cos(a), strafe: -Math.sin(a) }
  }

  private turn(me: Actor, yaw: number, pitch: number, dt: number, k = 1): { readonly yaw: number; readonly pitch: number } {
    const max = this.skill.turnSpeed * k * dt
    const dy = wrapAngle(yaw - me.yaw)
    const ease = Math.min(1, Math.abs(dy) * 3 + 0.15)
    return { yaw: me.yaw + clamp(dy, -max * ease, max * ease), pitch: approach(me.pitch, pitch, max * 0.8) }
  }

  /** Без врагов: идёт к цели, красит вокруг, по своей краске плывёт. */
  private roam(world: World, me: Actor, dt: number): PlayerInput {
    const next = this.nextPoint(me)
    const spot = this.mem.paintAim
    const eye = eyeOf(me.move)
    const ammo = me.weapon.mag[me.weapon.current] + me.weapon.reserve[me.weapon.current]
    const cap = WEAPONS[me.weapon.current].mag + WEAPONS[me.weapon.current].reserve
    const wantsRefill = this.mem.hide || ammo < cap * 0.2 || (me.move.form === 'slime' && ammo < cap * 0.85)
    const ownAhead = next ? world.paint.sampleTop(me.move.ground, next.point) === me.team : true
    const swim = me.move.footing === 'own' && ownAhead && (wantsRefill || !spot)
    const slime = swim || (me.move.form === 'slime' && !me.move.grounded)
    const look = spot && !slime ? spot : next ? add(next.point, vec(0, 0.9, 0)) : null
    const aim = look ? this.turn(me, yawTo(eye, look), pitchTo(eye, look), dt) : { yaw: me.yaw, pitch: me.pitch }
    const near = spot ? Math.abs(wrapAngle(yawTo(eye, spot) - aim.yaw)) < 0.35 && Math.abs(pitchTo(eye, spot) - aim.pitch) < 0.3 : false
    const pause = slime && wantsRefill && this.mem.hide
    const go = next && !pause ? this.steer(me, next.point, aim.yaw) : { forward: 0, strafe: 0 }
    return { ...IDLE_INPUT, ...go, ...aim, jump: next?.jump ?? false, slime, fire: near && !slime, weapon: this.mem.weapon }
  }

  /** Бой: держит дистанцию под оружие, стрейфится, раненым ныряет в краску. */
  private fight(me: Actor, foe: Actor, dt: number): PlayerInput {
    const eye = eyeOf(me.move)
    const base = centerOf(foe.move.pos, foe.move.form)
    const lift = this.mem.aimHead ? 0.5 : 0.05
    const d = distance(eye, base)
    const err = scale(this.mem.wobble, clamp(d / 12, 0.35, 1.4))
    const lead = scale(foe.move.vel, -0.05)
    const at = add(add(add(base, vec(0, lift, 0)), err), lead)
    const yaw = yawTo(eye, at) - me.weapon.kickYaw * 0.7
    const pitch = pitchTo(eye, at) - me.weapon.kickPitch * 0.7
    const aim = this.turn(me, yaw, pitch, dt, 1.25)
    const off = Math.hypot(wrapAngle(yaw - aim.yaw), pitch - aim.pitch)
    const ready = this.mem.seenFor > this.skill.reaction && off < Math.atan2(0.6, d) + 0.02
    const flee = this.mem.hide && me.move.footing === 'own'
    const [near, far] = RANGES[me.weapon.current]!
    const push = d > far ? 1 : d < near ? -0.8 : 0.15
    const next = push > 0.5 ? this.nextPoint(me) : null
    const chase = next && this.mem.step < this.mem.path.length && d > far * 1.6 ? this.steer(me, next.point, aim.yaw) : null
    const jump = this.rng() < dt * 0.35 || (chase !== null && (next?.jump ?? false))
    return {
      ...IDLE_INPUT,
      ...aim,
      forward: chase ? chase.forward : flee ? -1 : push,
      strafe: chase ? chase.strafe : this.mem.strafe,
      jump: jump && !flee,
      slime: flee,
      fire: ready && !flee,
      weapon: this.mem.weapon,
    }
  }

  /** Застрял — прыгает и меняет маршрут. */
  private unstick(me: Actor, inp: PlayerInput): PlayerInput {
    const tries = Math.hypot(inp.forward, inp.strafe) > 0.3
    if (!tries || this.mem.stuckFor < 0.5) return inp
    if (this.mem.stuckFor > 1.1) this.mem = { ...this.mem, repathLeft: 0, stuckFor: 0, paintAim: null }
    return { ...inp, jump: me.move.grounded, strafe: this.mem.strafe * 0.8 }
  }
}

