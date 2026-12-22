import type { Actor, Control, PlayerInput, ShotRequest } from './actor'
import { createActor, placeActor, stepActor, tickVitals } from './actor'
import type { Pose } from './combat'
import type { Team } from './config'
import { BERRY, LIME, MATCH, MAX_STEP, TEAMS } from './config'
import type { GameEvent, Phase } from './events'
import { PoseHistory } from './history'
import type { ArenaMap, SpawnPoint } from './map'
import { createArena } from './map'
import type { MoveEnv, MoveState } from './movement'
import { isSubmerged } from './movement'
import type { Coverage, Stamp } from './paint'
import { PaintField, makeStamp } from './paint'
import type { Rng } from './rng'
import { createRng } from './rng'
import type { Target } from './shots'
import { resolveShot } from './shots'
import type { SurfaceSet } from './surfaces'
import { buildSurfaces } from './surfaces'
import type { Vec3 } from './vec'
import { distanceXZ, vec } from './vec'
import type { WeaponId } from './weapons'

/** Насколько в прошлом создатель комнаты видит игроков по сети (сглаживание). */
export const REMOTE_VIEW_DELAY = 0.09
const MAX_REWIND = 0.45

export interface MatchResult {
  readonly winner: Team | 0
  readonly coverage: Coverage
}

export type InputSource = (a: Actor, dt: number) => PlayerInput

export interface Arena {
  readonly map: ArenaMap
  readonly surfaces: SurfaceSet
}

let sharedArena: Arena | null = null
/** Карта одна на всю игру, поэтому собираем её один раз. */
export const getArena = (): Arena => {
  if (!sharedArena) {
    const map = createArena()
    sharedArena = { map, surfaces: buildSurfaces(map) }
  }
  return sharedArena
}

export const poseOf = (m: MoveState): Pose => ({ pos: m.pos, form: m.form, submerged: isSubmerged(m) })

/**
 * Мир матча на стороне создателя. Только он решает, кто попал, что закрашено и какой счёт.
 * Объекты игроков неизменяемы: каждый шаг кладёт в таблицу новые.
 */
export class World {
  readonly map: ArenaMap
  readonly paint: PaintField
  time = 0
  phase: Phase = 'countdown'
  phaseLeft: number = MATCH.countdown
  private readonly table = new Map<number, Actor>()
  private readonly histories = new Map<number, PoseHistory>()
  private events: GameEvent[] = []
  private readonly rng: Rng
  private readonly duration: number

  constructor(seed = 1, duration: number = MATCH.duration) {
    const arena = getArena()
    this.map = arena.map
    this.paint = new PaintField(arena.surfaces, arena.map)
    this.rng = createRng(seed)
    this.duration = duration
  }

  get actors(): readonly Actor[] {
    return [...this.table.values()]
  }

  actor(id: number): Actor | undefined {
    return this.table.get(id)
  }

  env(team: Team): MoveEnv {
    return { map: this.map, paint: this.paint, team }
  }

  /** Добавляет игрока и сразу ставит его на базу. */
  addActor(id: number, name: string, team: Team, control: Control): void {
    this.table.set(id, createActor(id, name, team, control))
    this.histories.set(id, new PoseHistory())
    this.spawn(id)
  }

  removeActor(id: number): void {
    this.table.delete(id)
    this.histories.delete(id)
  }

  start(): void {
    this.phase = 'countdown'
    this.phaseLeft = MATCH.countdown
    for (const s of this.map.spawns) this.applyStamps([makeStamp(s.pos, 2.3, 100 + Math.round(s.pos.z), s.team)], null)
    this.emit({ k: 'phase', phase: 'countdown' })
  }

  step(dt: number, inputOf: InputSource): void {
    const parts = Math.max(1, Math.ceil(dt / MAX_STEP - 1e-6))
    for (let i = 0; i < parts; i++) this.tick(dt / parts, inputOf)
  }

  private tick(dt: number, inputOf: InputSource): void {
    this.time += dt
    this.tickPhase(dt)
    for (const id of this.table.keys()) this.tickActor(id, dt, inputOf)
  }

  private tickPhase(dt: number): void {
    if (this.phase === 'ended') return
    this.phaseLeft = Math.max(0, this.phaseLeft - dt)
    if (this.phaseLeft > 0) return
    this.phase = this.phase === 'countdown' ? 'playing' : 'ended'
    this.phaseLeft = this.phase === 'playing' ? this.duration : 0
    this.emit({ k: 'phase', phase: this.phase })
  }

  private tickActor(id: number, dt: number, inputOf: InputSource): void {
    const a = this.table.get(id)
    if (!a) return
    if (!a.alive) {
      const respawnLeft = a.respawnLeft - dt
      this.table.set(id, { ...a, respawnLeft })
      if (respawnLeft <= 0 && this.phase !== 'ended') this.spawn(id)
      return
    }
    const live = tickVitals(a, dt)
    if (a.control === 'remote') {
      this.table.set(id, live)
      return
    }
    this.simulate(live, dt, inputOf(live, dt))
  }

  private simulate(a: Actor, dt: number, raw: PlayerInput): void {
    const playing = this.phase === 'playing'
    const inp = playing ? raw : { ...raw, forward: 0, strafe: 0, jump: false, fire: false, slime: false }
    const step = stepActor(a, inp, dt, this.env(a.team), playing)
    this.table.set(a.id, step.actor)
    this.histories.get(a.id)!.push(this.time, poseOf(step.actor.move))
    for (const what of step.moveEvents) this.emit({ k: 'move', id: a.id, what })
    if (step.weaponEvents.includes('reload')) this.emit({ k: 'reload', id: a.id })
    if (step.shot) this.fire(a.id, step.shot, this.time - REMOTE_VIEW_DELAY, a.control === 'local')
  }

  /** Принимает проверенное состояние игрока по сети. */
  acceptRemote(id: number, move: MoveState, yaw: number, pitch: number, weapon: WeaponId): void {
    const a = this.table.get(id)
    if (!a || !a.alive || a.control !== 'remote') return
    this.table.set(id, { ...a, move, yaw, pitch, weapon: { ...a.weapon, current: weapon } })
    this.histories.get(id)!.push(this.time, poseOf(move))
    if (move.form === 'slime' && a.move.form !== 'slime') this.emit({ k: 'move', id, what: 'enter' })
    if (move.form === 'exiting' && a.move.form === 'slime') this.emit({ k: 'move', id, what: 'leave' })
  }

  /** Возвращает игрока туда, где его видит создатель комнаты. */
  correctRemote(id: number): void {
    const a = this.table.get(id)
    if (a) this.table.set(id, { ...a, epoch: a.epoch + 1 })
  }

  /** Игрок по сети начал перезарядку: остальным нужен звук. */
  noteReload(id: number): void {
    if (this.table.get(id)?.alive) this.emit({ k: 'reload', id })
  }

  /** Выстрел игрока по сети: viewTime — момент, который он видел на экране. */
  fireRemote(id: number, req: ShotRequest, viewTime: number): void {
    const a = this.table.get(id)
    if (!a || !a.alive || a.move.form !== 'human' || this.phase !== 'playing') return
    this.table.set(id, { ...a, protectLeft: 0 })
    this.fire(id, req, Math.min(this.time, Math.max(this.time - MAX_REWIND, viewTime)), 'all')
  }

  poseAt(id: number, t: number): Pose | null {
    return this.histories.get(id)?.at(t) ?? null
  }

  /** Кого и где видит стрелок. У бота нет задержки, у создателя сглажены только игроки по сети. */
  private targetsFor(shooter: Actor, viewTime: number, rewind: boolean | 'all'): readonly Target[] {
    return this.actors
      .filter((t) => t.alive && t.team !== shooter.team)
      .map((t) => {
        const past = rewind === 'all' || (rewind && t.control === 'remote')
        return { id: t.id, pose: (past ? this.poseAt(t.id, viewTime) : null) ?? poseOf(t.move) }
      })
  }

  private fire(id: number, req: ShotRequest, viewTime: number, rewind: boolean | 'all'): void {
    const shooter = this.table.get(id)!
    const out = resolveShot(this.map, this.targetsFor(shooter, viewTime, rewind), id, shooter.team, req)
    this.emit({ k: 'shot', id, weapon: req.weapon, origin: req.origin, ends: out.ends })
    this.applyStamps(out.stamps, id)
    for (const d of out.damage) this.hurt(id, d.id, d.amount, d.head, req.weapon)
  }

  private hurt(by: number, to: number, amount: number, head: boolean, weapon: WeaponId): void {
    const v = this.table.get(to)
    if (!v || !v.alive || v.protectLeft > 0) return
    const hp = v.hp - amount
    this.table.set(to, { ...v, hp, sinceHurt: 0 })
    this.emit({ k: 'hit', by, to, amount: Math.round(amount), head })
    if (hp <= 0) this.pop(by, to, weapon, head)
  }

  /** Выбитый игрок лопается кляксой цвета соперника. */
  private pop(by: number, to: number, weapon: WeaponId, head: boolean): void {
    const v = this.table.get(to)!
    const killer = this.table.get(by)
    this.table.set(to, {
      ...v,
      alive: false,
      hp: 0,
      respawnLeft: MATCH.respawnDelay,
      stats: { ...v.stats, deaths: v.stats.deaths + 1 },
    })
    this.histories.get(to)!.reset()
    this.emit({ k: 'kill', by, to, weapon, head })
    if (!killer) return
    this.table.set(by, { ...killer, stats: { ...killer.stats, kills: killer.stats.kills + 1 } })
    this.applyStamps(this.burstStamps(v.move.pos, killer.team), by)
  }

  private burstStamps(pos: Vec3, team: Team): readonly Stamp[] {
    const seed = () => Math.floor(this.rng() * 65536)
    const around = Array.from({ length: 5 }, () => {
      const p = vec(pos.x + (this.rng() - 0.5) * 4, pos.y + 0.05, pos.z + (this.rng() - 0.5) * 4)
      return makeStamp(p, 0.5 + this.rng() * 0.5, seed(), team)
    })
    return [makeStamp({ ...pos, y: pos.y + 0.05 }, 2.1, seed(), team), ...around]
  }

  private applyStamps(stamps: readonly Stamp[], by: number | null): void {
    if (stamps.length === 0) return
    let gained = 0
    for (const s of stamps) gained += this.paint.stamp(s)
    this.emit({ k: 'paint', stamps })
    const a = by === null ? undefined : this.table.get(by)
    if (a && gained > 0) this.table.set(a.id, { ...a, stats: { ...a.stats, painted: a.stats.painted + gained } })
  }

  private spawn(id: number): void {
    const a = this.table.get(id)!
    const point = this.pickSpawn(a)
    this.table.set(id, placeActor(a, point.pos, point.yaw))
    this.histories.get(id)!.reset()
    this.histories.get(id)!.push(this.time, poseOf(this.table.get(id)!.move))
    this.applyStamps([makeStamp(point.pos, 1.6, Math.floor(this.rng() * 65536), a.team)], null)
    this.emit({ k: 'spawn', id })
  }

  /** Своя точка, где просторнее всего. */
  private pickSpawn(a: Actor): SpawnPoint {
    const others = this.actors.filter((o) => o.alive && o.id !== a.id)
    const room = (s: SpawnPoint) => Math.min(20, ...others.map((o) => distanceXZ(o.move.pos, s.pos)))
    return this.map.spawns.filter((s) => s.team === a.team).reduce((best, s) => (room(s) > room(best) + 0.01 ? s : best))
  }

  result(): MatchResult {
    const coverage = this.paint.coverage()
    const winner = coverage.lime === coverage.berry ? 0 : coverage.lime > coverage.berry ? LIME : BERRY
    return { winner, coverage }
  }

  teamCount(team: Team, control?: Control): number {
    return this.actors.filter((a) => a.team === team && (!control || a.control === control)).length
  }

  /** Команда, где меньше живых людей: туда попадёт вошедший позже. */
  teamForNewcomer(): Team | null {
    const open = TEAMS.filter((t) => this.teamCount(t, 'bot') > 0)
    const humans = (t: Team) => this.teamCount(t) - this.teamCount(t, 'bot')
    return open.length ? open.reduce((a, b) => (humans(b) < humans(a) ? b : a)) : null
  }

  private emit(e: GameEvent): void {
    this.events.push(e)
  }

  drainEvents(): readonly GameEvent[] {
    const out = this.events
    this.events = []
    return out
  }
}
