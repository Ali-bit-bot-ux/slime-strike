import type { HumanSlot } from '../app/hostSession'
import { HOST_ID, HostSession } from '../app/hostSession'
import type { Actor } from '../core/actor'
import type { Team } from '../core/config'
import { BERRY, LIME, MATCH, TEAMS, enemyOf } from '../core/config'
import type { GameEvent } from '../core/events'
import { isSubmerged } from '../core/movement'
import { bytesToText } from './base64'
import { PlayerGuard } from './guard'
import type { ActorSnap, ClientMessage, HostMessage, LobbyMember, LobbyRules, MatchRules, RosterEntry, Snapshot } from './protocol'
import { MAX_EVENTS, MAX_STAMPS, PAINT_CHUNK, PROTOCOL, decodeClient, encodeHost } from './protocol'
import type { HostTransport, Link } from './transport'

const SNAP_EVERY = 1 / 30
const CHECK_EVERY = 4
/** Больше сообщений в секунду честная игра не шлёт. */
const MAX_RATE = 220
const MAX_BAD = 40
/** Соединений больше, чем мест: лишние нужны, только чтобы вежливо ответить «комната заполнена». */
const MAX_LINKS = 12
const HELLO_LIMIT = 8000
const CONGESTED_LIMIT = 10000
/** Как часто гость может просить о дорогих действиях, миллисекунды. */
const PAUSES = { resync: 3000, reload: 1000, swap: 500 } as const

interface Guest {
  id: number
  readonly link: Link
  name: string
  team: Team
  joined: boolean
  guard: PlayerGuard | null
  epoch: number
  deaths: number
  bad: number
  count: number
  windowStart: number
  readonly since: number
  /** С какого времени очередь на отправку забита. */
  stuckSince: number | null
  readonly asked: Partial<Record<keyof typeof PAUSES, number>>
}

/** Комната на стороне создателя: лобби, приём гостей и рассылка матча. */
export class HostRoom {
  session: HostSession | null = null
  /** Лобби изменилось: экран нужно перерисовать. */
  onChange: (() => void) | null = null
  private readonly guests = new Set<Guest>()
  private readonly transport: HostTransport
  private self: LobbyMember
  private options: LobbyRules
  private nextId = HOST_ID + 1
  private snapLeft = 0
  private checkLeft = CHECK_EVERY
  private lastTick = 0
  private readonly now: () => number
  private readonly sweeper: ReturnType<typeof setInterval>

  constructor(transport: HostTransport, name: string, options: LobbyRules, now: () => number = () => performance.now()) {
    this.now = now
    this.transport = transport
    this.self = { id: HOST_ID, name, team: LIME }
    this.options = options
    transport.onLink = (link) => this.accept(link)
    this.sweeper = setInterval(() => this.sweep(), 2000)
  }

  get code(): string {
    return this.transport.code
  }

  get settings(): LobbyRules {
    return this.options
  }

  get members(): readonly LobbyMember[] {
    const joined = [...this.guests].filter((g) => g.joined)
    return [this.self, ...joined.map(({ id, name, team }) => ({ id, name, team }))]
  }

  // ---------- Лобби ----------

  /** Меняет настройки. Размер нельзя сделать меньше, чем уже собралось людей. */
  configure(patch: Partial<LobbyRules>): void {
    const need = Math.ceil(this.members.length / 2)
    const teamSize = Math.min(MATCH.maxTeam, Math.max(need, patch.teamSize ?? this.options.teamSize))
    this.options = { ...this.options, ...patch, teamSize }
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
    for (const g of this.guests) if (g.joined && g.id === id) g.team = team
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
    if (this.guests.size >= MAX_LINKS) return link.close()
    const now = this.now()
    const g: Guest = {
      id: -1, link, name: '', team: LIME, joined: false, guard: null, epoch: -1, deaths: -1,
      bad: 0, count: 0, windowStart: now, since: now, stuckSince: null, asked: {},
    }
    this.guests.add(g)
    link.onMessage = (data) => this.receive(g, data)
    link.onClose = () => this.leave(g)
  }

  private receive(g: Guest, data: unknown): void {
    if (!this.guests.has(g) || !this.withinRate(g)) return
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
    if (++g.count > MAX_RATE * 5) this.kick(g)
    return g.count <= MAX_RATE
  }

  /** Не чаще положенного: просьбы дешёвые, а ответы на них дорогие. */
  private mayAsk(g: Guest, what: keyof typeof PAUSES): boolean {
    const now = this.now()
    if (now - (g.asked[what] ?? -Infinity) < PAUSES[what]) return false
    g.asked[what] = now
    return true
  }

  /** Отключает тех, кто не представился или давно не успевает принимать данные. */
  private sweep(): void {
    const now = this.now()
    for (const g of this.guests) {
      g.stuckSince = g.link.congested ? (g.stuckSince ?? now) : null
      const silent = !g.joined && now - g.since > HELLO_LIMIT
      if (silent || (g.stuckSince !== null && now - g.stuckSince > CONGESTED_LIMIT)) this.kick(g)
    }
  }

  private hello(g: Guest, m: Extract<ClientMessage, { t: 'hello' }>): void {
    if (g.joined) return
    if (m.version !== PROTOCOL) return this.deny(g, 'version')
    const live = this.liveSession
    const team = live ? this.matchSeat(live) : this.lobbySeat()
    if (team === null) return this.deny(g, 'full')
    g.id = this.nextId++
    g.name = this.uniqueName(m.name)
    g.team = team
    g.joined = true
    this.send(g, { t: 'welcome', id: g.id })
    this.publishLobby()
    if (live) this.joinMatch(g, live)
  }

  /** Матч, в который ещё можно войти. На экране итогов новичок ждёт в лобби следующего. */
  private get liveSession(): HostSession | null {
    return this.session && this.session.world.phase !== 'ended' ? this.session : null
  }

  /** Место бота, а если остались одни люди — новое место в каждой команде. */
  private matchSeat(s: HostSession): Team | null {
    const seat = s.world.teamForNewcomer()
    if (seat !== null || this.options.teamSize >= MATCH.maxTeam) return seat
    this.options = { ...this.options, teamSize: this.options.teamSize + 1 }
    return s.world.teamCount(BERRY) < s.world.teamCount(LIME) ? BERRY : LIME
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
    this.guests.delete(g)
    g.link.close()
  }

  private kick(g: Guest): void {
    g.link.close()
    this.leave(g)
  }

  private leave(g: Guest): void {
    if (!this.guests.delete(g) || !g.joined) return
    if (this.session) {
      this.session.world.removeActor(g.id)
      if (this.liveSession) this.session.squad.fill(this.options.teamSize)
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
    for (const g of this.guests) if (g.joined) this.sendMatch(g)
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
    s.squad.fill(this.options.teamSize)
    this.sendMatch(g)
    this.publishRoster()
  }

  private sendMatch(g: Guest): void {
    g.guard = null
    g.epoch = -1
    g.deaths = -1
    this.send(g, { t: 'start', rules: this.rules(), snap: this.snapshot(), roster: this.roster() })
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
    if (m.t === 'swap') return void (this.mayAsk(g, 'swap') && this.swap(g.id))
    const s = this.session
    const a = s?.world.actor(g.id)
    if (!s || !a) return
    if (m.t === 'resync' && !g.link.congested && this.mayAsk(g, 'resync')) this.sendPaint(g)
    if (m.t === 'reload' && this.mayAsk(g, 'reload')) s.world.noteReload(g.id)
    if (m.t === 'state') this.applyState(g, a, m, s)
    if (m.t === 'shot') this.applyShot(g, a, m, s)
  }

  /** Сторож следует за эпохой: новая жизнь обнуляет счётчики, возврат на место — нет. */
  private guardFor(g: Guest, a: Actor, time: number): PlayerGuard {
    if (!g.guard) g.guard = new PlayerGuard(a.move.pos, time)
    if (g.epoch !== a.epoch) {
      if (g.deaths === a.stats.deaths) g.guard.correct(a.move.pos)
      else g.guard.respawn(a.move.pos, time)
      g.epoch = a.epoch
      g.deaths = a.stats.deaths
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
    const shot = this.guardFor(g, a, s.world.time).shot(m.shot, a.move, s.world.env(a.team), s.world.time)
    if (shot) s.world.fireRemote(g.id, shot, m.viewTime)
  }

  /** Рассылка после каждого шага мира: события сразу, снимки 30 раз в секунду. */
  private publish(events: readonly GameEvent[]): void {
    const time = this.session!.world.time
    const dt = Math.max(0, time - this.lastTick)
    this.lastTick = time
    for (const list of splitEvents(events)) this.broadcast({ t: 'events', list })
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
    const { lime, berry, holder } = w.score()
    return { time: w.time, phase: w.phase, phaseLeft: w.phaseLeft, points: { lime, berry, holder }, actors: w.actors.map(snapOf) }
  }

  private rules(): MatchRules {
    const w = this.session!.world
    return { map: w.map.id, mode: w.mode, goal: w.goal }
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
    for (const g of this.guests) if (g.joined && !(droppable && g.link.congested)) g.link.send(text)
  }

  close(): void {
    clearInterval(this.sweeper)
    this.broadcast({ t: 'bye' })
    for (const g of this.guests) {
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

/** Делит события одного шага на сообщения, которые гость согласен принять. */
const splitEvents = (events: readonly GameEvent[]): readonly (readonly GameEvent[])[] => {
  const out: GameEvent[][] = []
  let stamps = Infinity
  for (const e of events) {
    const add = e.k === 'paint' ? e.stamps.length : 0
    const last = out[out.length - 1]
    if (!last || last.length >= MAX_EVENTS || stamps + add > MAX_STAMPS) {
      out.push([e])
      stamps = add
    } else {
      last.push(e)
      stamps += add
    }
  }
  return out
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
