import type { HumanSlot } from '../app/hostSession'
import { HOST_ID, HostSession } from '../app/hostSession'
import type { Actor } from '../core/actor'
import type { Difficulty } from '../core/bot'
import type { Team } from '../core/config'
import { BERRY, LIME, MATCH, TEAMS, enemyOf } from '../core/config'
import type { GameEvent } from '../core/events'
import { isSubmerged } from '../core/movement'
import { bytesToText } from './base64'
import { PlayerGuard } from './guard'
import type { ActorSnap, ClientMessage, HostMessage, LobbyMember, RosterEntry, Snapshot } from './protocol'
import { PAINT_CHUNK, PROTOCOL, decodeClient, encodeHost } from './protocol'
import type { HostTransport, Link } from './transport'

const SNAP_EVERY = 1 / 30
const CHECK_EVERY = 4
/** Больше сообщений в секунду честная игра не шлёт. */
const MAX_RATE = 220
const MAX_BAD = 40

interface Guest {
  readonly id: number
  readonly link: Link
  name: string
  team: Team
  joined: boolean
  guard: PlayerGuard | null
  epoch: number
  bad: number
  count: number
  windowStart: number
}

export interface RoomOptions {
  readonly teamSize: number
  readonly difficulty: Difficulty
}

/** Комната на стороне создателя: лобби, приём гостей и рассылка матча. */
export class HostRoom {
  session: HostSession | null = null
  /** Лобби изменилось: экран нужно перерисовать. */
  onChange: (() => void) | null = null
  private readonly guests = new Map<number, Guest>()
  private readonly transport: HostTransport
  private self: LobbyMember
  private options: RoomOptions
  private nextId = HOST_ID + 1
  private snapLeft = 0
  private checkLeft = CHECK_EVERY
  private lastTick = 0
  private readonly now: () => number

  constructor(transport: HostTransport, name: string, options: RoomOptions, now: () => number = () => performance.now()) {
    this.now = now
    this.transport = transport
    this.self = { id: HOST_ID, name, team: LIME }
    this.options = options
    transport.onLink = (link) => this.accept(link)
  }

  get code(): string {
    return this.transport.code
  }

  get settings(): RoomOptions {
    return this.options
  }

  get members(): readonly LobbyMember[] {
    const joined = [...this.guests.values()].filter((g) => g.joined)
    return [this.self, ...joined.map(({ id, name, team }) => ({ id, name, team }))]
  }

  // ---------- Лобби ----------

  /** Меняет настройки. Размер нельзя сделать меньше, чем уже собралось людей. */
  configure(patch: Partial<RoomOptions>): void {
    const need = Math.ceil(this.members.length / 2)
    const teamSize = Math.min(MATCH.maxTeam, Math.max(need, patch.teamSize ?? this.options.teamSize))
    this.options = { teamSize, difficulty: patch.difficulty ?? this.options.difficulty }
    this.rebalance()
    this.publishLobby()
  }

  private rebalance(): void {
    for (const t of TEAMS) {
      const extra = this.members.filter((m) => m.team === t).slice(this.options.teamSize)
      for (const m of extra) this.setTeam(m.id, enemyOf(t))
    }
  }

  private setTeam(id: number, team: Team): void {
    if (id === this.self.id) this.self = { ...this.self, team }
    const g = this.guests.get(id)
    if (g) g.team = team
  }

  swap(id: number): void {
    if (this.session) return
    const me = this.members.find((m) => m.id === id)
    if (!me) return
    const other = enemyOf(me.team)
    if (this.members.filter((m) => m.team === other).length >= this.options.teamSize) return
    this.setTeam(id, other)
    this.publishLobby()
  }

  private publishLobby(): void {
    this.broadcast({ t: 'lobby', members: this.members, ...this.options })
    this.onChange?.()
  }

  // ---------- Гости ----------

  private accept(link: Link): void {
    const g: Guest = {
      id: this.nextId++, link, name: '', team: LIME, joined: false, guard: null, epoch: -1, bad: 0, count: 0, windowStart: this.now(),
    }
    this.guests.set(g.id, g)
    link.onMessage = (data) => this.receive(g, data)
    link.onClose = () => this.leave(g)
  }

  private receive(g: Guest, data: unknown): void {
    if (!this.guests.has(g.id) || !this.withinRate(g)) return
    const m = decodeClient(data)
    if (!m) {
      if (++g.bad > MAX_BAD) this.kick(g)
      return
    }
    if (m.t === 'hello') this.hello(g, m)
    else if (m.t === 'bye') this.kick(g)
    else if (g.joined) this.handle(g, m)
  }

  private withinRate(g: Guest): boolean {
    const now = this.now()
    if (now - g.windowStart > 1000) {
      g.windowStart = now
      g.count = 0
    }
    return ++g.count <= MAX_RATE
  }

  private hello(g: Guest, m: Extract<ClientMessage, { t: 'hello' }>): void {
    if (g.joined) return
    if (m.version !== PROTOCOL) return this.deny(g, 'version')
    const team = this.session ? this.session.world.teamForNewcomer() : this.lobbySeat()
    if (team === null) return this.deny(g, 'full')
    g.name = this.uniqueName(m.name)
    g.team = team
    g.joined = true
    this.send(g, { t: 'welcome', id: g.id })
    this.publishLobby()
    if (this.session) this.joinMatch(g, this.session)
  }

  private lobbySeat(): Team | null {
    const n = (t: Team) => this.members.filter((m) => m.team === t).length
    const team = n(BERRY) < n(LIME) ? BERRY : LIME
    if (n(team) < this.options.teamSize) return team
    if (this.options.teamSize >= MATCH.maxTeam) return null
    this.options = { ...this.options, teamSize: this.options.teamSize + 1 }
    return team
  }

  private uniqueName(name: string): string {
    const used = new Set(this.members.map((m) => m.name))
    if (!used.has(name)) return name
    for (let i = 2; i < 10; i++) if (!used.has(`${name} ${i}`)) return `${name} ${i}`
    return name
  }

  private deny(g: Guest, why: 'full' | 'version'): void {
    this.send(g, { t: 'deny', why })
    this.guests.delete(g.id)
    g.link.close()
  }

  private kick(g: Guest): void {
    g.link.close()
    this.leave(g)
  }

  private leave(g: Guest): void {
    if (!this.guests.delete(g.id) || !g.joined) return
    if (this.session) {
      this.session.world.removeActor(g.id)
      this.session.squad.fill(this.options.teamSize)
      this.publishRoster()
    }
    this.publishLobby()
  }

  // ---------- Матч ----------

  startMatch(seed: number, duration?: number): HostSession {
    this.session?.dispose()
    const slots: readonly HumanSlot[] = this.members.filter((m) => m.id !== HOST_ID)
    this.session = new HostSession({ ...this.options, seed, duration }, this.self, slots)
    this.session.onTick = (events) => this.publish(events)
    this.lastTick = 0
    this.snapLeft = 0
    this.checkLeft = CHECK_EVERY
    for (const g of this.guests.values()) if (g.joined) this.sendMatch(g)
    return this.session
  }

  /** Создатель вернулся в лобби: гости тоже. */
  stopMatch(): void {
    this.session?.dispose()
    this.session = null
    this.broadcast({ t: 'stop' })
    this.publishLobby()
  }

  private joinMatch(g: Guest, s: HostSession): void {
    s.squad.release(g.team)
    s.world.addActor(g.id, g.name, g.team, 'remote')
    this.sendMatch(g)
    this.publishRoster()
  }

  private sendMatch(g: Guest): void {
    g.guard = null
    g.epoch = -1
    this.send(g, { t: 'start', snap: this.snapshot(), roster: this.roster() })
    this.sendPaint(g)
  }

  private sendPaint(g: Guest): void {
    const text = bytesToText(this.session!.world.paint.encode())
    const count = Math.max(1, Math.ceil(text.length / PAINT_CHUNK))
    for (let index = 0; index < count; index++) {
      this.send(g, { t: 'paint', index, count, data: text.slice(index * PAINT_CHUNK, (index + 1) * PAINT_CHUNK) })
    }
  }

  private handle(g: Guest, m: ClientMessage): void {
    if (m.t === 'swap') return this.swap(g.id)
    const s = this.session
    const a = s?.world.actor(g.id)
    if (!s || !a) return
    if (m.t === 'resync') this.sendPaint(g)
    if (m.t === 'reload') s.world.noteReload(g.id)
    if (m.t === 'state') this.applyState(g, a, m, s)
    if (m.t === 'shot') this.applyShot(g, a, m, s)
  }

  /** Сторож следует за эпохой: новое появление обнуляет его счётчики. */
  private guardFor(g: Guest, a: Actor, time: number): PlayerGuard {
    if (!g.guard) g.guard = new PlayerGuard(a.move.pos, time)
    if (g.epoch !== a.epoch) {
      g.guard.reset(a.move.pos, time, a.protectLeft > 0)
      g.epoch = a.epoch
    }
    return g.guard
  }

  private applyState(g: Guest, a: Actor, m: Extract<ClientMessage, { t: 'state' }>, s: HostSession): void {
    if (!a.alive || m.report.epoch !== a.epoch || s.world.phase !== 'playing') return
    const w = s.world
    const move = this.guardFor(g, a, w.time).move(m.report, w.env(a.team), w.time)
    if (move) w.acceptRemote(g.id, move, m.report.yaw, m.report.pitch, m.report.weapon)
    else w.correctRemote(g.id)
  }

  private applyShot(g: Guest, a: Actor, m: Extract<ClientMessage, { t: 'shot' }>, s: HostSession): void {
    if (!a.alive || a.move.form !== 'human') return
    const shot = this.guardFor(g, a, s.world.time).shot(m.shot, a.move, s.world.time)
    if (shot) s.world.fireRemote(g.id, shot, m.viewTime)
  }

  /** Рассылка после каждого шага мира: события сразу, снимки 30 раз в секунду. */
  private publish(events: readonly GameEvent[]): void {
    const time = this.session!.world.time
    const dt = Math.max(0, time - this.lastTick)
    this.lastTick = time
    if (events.length > 0) this.broadcast({ t: 'events', list: events })
    const urgent = events.some((e) => e.k === 'spawn' || e.k === 'kill' || e.k === 'phase')
    this.snapLeft -= dt
    if (this.snapLeft <= 0 || urgent) {
      this.snapLeft = Math.max(0, this.snapLeft + SNAP_EVERY)
      this.broadcast({ t: 'snap', snap: this.snapshot() }, !urgent)
    }
    this.checkLeft -= dt
    if (this.checkLeft <= 0) {
      this.checkLeft = CHECK_EVERY
      this.broadcast({ t: 'check', hash: this.session!.world.paint.hash() })
    }
  }

  private snapshot(): Snapshot {
    const w = this.session!.world
    return { time: w.time, phase: w.phase, phaseLeft: w.phaseLeft, actors: w.actors.map(snapOf) }
  }

  private roster(): readonly RosterEntry[] {
    return this.session!.world.actors.map((a) => ({ id: a.id, name: a.name, team: a.team, bot: a.control === 'bot' }))
  }

  private publishRoster(): void {
    this.broadcast({ t: 'roster', roster: this.roster() })
  }

  // ---------- Отправка ----------

  private send(g: Guest, m: HostMessage): void {
    g.link.send(encodeHost(m))
  }

  private broadcast(m: HostMessage, droppable = false): void {
    if (this.guests.size === 0) return
    const text = encodeHost(m)
    for (const g of this.guests.values()) if (g.joined && !(droppable && g.link.congested)) g.link.send(text)
  }

  close(): void {
    this.broadcast({ t: 'bye' })
    for (const g of this.guests.values()) {
      g.link.onClose = null
      g.link.close()
    }
    this.guests.clear()
    this.session?.dispose()
    this.session = null
    // Прощание должно успеть уйти до закрытия соединений.
    setTimeout(() => this.transport.close(), 400)
  }
}

const snapOf = (a: Actor): ActorSnap => ({
  id: a.id,
  pos: a.move.pos,
  yaw: a.yaw,
  pitch: a.pitch,
  form: a.move.form,
  climb: a.move.climb,
  weapon: a.weapon.current,
  alive: a.alive,
  grounded: a.move.grounded,
  shielded: a.protectLeft > 0,
  submerged: isSubmerged(a.move),
  hp: Math.max(0, a.hp),
  epoch: a.epoch,
  respawnLeft: a.respawnLeft,
  kills: a.stats.kills,
  deaths: a.stats.deaths,
  painted: a.stats.painted,
})
