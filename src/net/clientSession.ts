import type { Frame, ActorView } from '../app/frame'
import { selfOfActor } from '../app/frame'
import type { Session } from '../app/session'
import type { Actor, PlayerInput } from '../core/actor'
import { createActor, placeActor, stepActor } from '../core/actor'
import type { Pose } from '../core/combat'
import { MAX_STEP } from '../core/config'
import type { GameEvent } from '../core/events'
import type { ArenaMap } from '../core/map'
import type { MatchScore } from '../core/mode'
import type { MoveEnv } from '../core/movement'
import { createMoveState, isSubmerged } from '../core/movement'
import { PaintField } from '../core/paint'
import { previewShot } from '../core/shots'
import { getArena } from '../core/world'
import { botName } from '../i18n'
import { HostClock } from './clock'
import type { ActorSnap, ClientMessage, MatchRules, RosterEntry, Snapshot } from './protocol'
import { ActorTrack } from './track'

/** Чужих показываем чуть в прошлом: за это время успевает прийти следующий снимок. */
export const VIEW_DELAY = 0.1
const REPORT_EVERY = 1 / 30

type Send = (m: ClientMessage) => void

const shareOf = (p: PaintField): { readonly lime: number; readonly berry: number } => {
  const { lime, berry } = p.coverage()
  return { lime, berry }
}

/**
 * Матч у гостя. Своё движение и выстрелы считаются сразу здесь,
 * а попадания, краску и счёт присылает создатель комнаты.
 */
export class ClientSession implements Session {
  readonly selfId: number
  private readonly rules: MatchRules
  private readonly map: ArenaMap
  private readonly paint: PaintField
  private readonly clock = new HostClock()
  private readonly tracks = new Map<number, ActorTrack>()
  private roster: ReadonlyMap<number, RosterEntry>
  private snap: Snapshot
  private me: Actor
  private events: readonly GameEvent[] = []
  private reportLeft = 0
  private local = 0
  private readonly send: Send

  constructor(selfId: number, rules: MatchRules, first: Snapshot, roster: readonly RosterEntry[], paint: Uint8Array, send: Send) {
    const { map, surfaces } = getArena(rules.map)
    this.rules = rules
    this.map = map
    this.selfId = selfId
    this.send = send
    this.paint = new PaintField(surfaces, map)
    if (!this.paint.load(paint)) throw new Error('Снимок краски повреждён')
    this.roster = new Map(roster.map((r) => [r.id, r]))
    this.snap = first
    const seat = this.roster.get(selfId)
    if (!seat) throw new Error('Создатель комнаты не выдал место в команде')
    this.me = createActor(selfId, seat.name, seat.team, 'local')
    this.applySnapshot(first)
  }

  // ---------- Сообщения создателя ----------

  setRoster(roster: readonly RosterEntry[]): void {
    this.roster = new Map(roster.map((r) => [r.id, r]))
    for (const id of this.tracks.keys()) if (!this.roster.has(id)) this.tracks.delete(id)
  }

  loadPaint(data: Uint8Array): void {
    this.paint.load(data)
  }

  /** Сверка: если краска вдруг разошлась, просим её целиком. */
  checkPaint(hash: number): void {
    if (this.paint.hash() !== hash) this.send({ t: 'resync' })
  }

  applySnapshot(s: Snapshot): void {
    this.clock.sample(s.time, this.local)
    this.snap = s
    for (const a of s.actors) {
      if (a.id === this.selfId) this.adoptSelf(a)
      else if (this.roster.has(a.id)) this.trackOf(a.id).push(s.time, a)
    }
  }

  private trackOf(id: number): ActorTrack {
    const hit = this.tracks.get(id)
    if (hit) return hit
    const made = new ActorTrack()
    this.tracks.set(id, made)
    return made
  }

  /** Жизнь и счёт берём у создателя, а позицию — только если он нас переставил. */
  private adoptSelf(a: ActorSnap): void {
    const moved = a.epoch !== this.me.epoch
    if (moved && a.alive) {
      const back = this.me.alive
        ? { ...this.me, move: createMoveState(a.pos) }
        : placeActor(this.me, a.pos, a.yaw)
      this.me = { ...back, epoch: a.epoch }
    }
    this.me = {
      ...this.me,
      alive: a.alive,
      hp: a.hp,
      respawnLeft: a.respawnLeft,
      protectLeft: a.shielded ? 1 : 0,
      stats: { kills: a.kills, deaths: a.deaths, painted: a.painted },
    }
  }

  applyEvents(list: readonly GameEvent[]): void {
    for (const e of list) {
      if (e.k === 'paint') for (const s of e.stamps) this.paint.stamp(s)
      if (e.k === 'kill' && e.to === this.selfId) this.me = { ...this.me, alive: false, hp: 0, respawnLeft: 3 }
    }
    // Свои действия уже показаны в момент нажатия, эхо от создателя не нужно.
    const echo = (e: GameEvent) => (e.k === 'shot' || e.k === 'reload' || e.k === 'move') && e.id === this.selfId
    this.events = [...this.events, ...list.filter((e) => !echo(e))]
  }

  // ---------- Свой игрок ----------

  private env(): MoveEnv {
    return { map: this.map, paint: this.paint, team: this.me.team }
  }

  private get viewTime(): number {
    return this.clock.at(this.local) - VIEW_DELAY
  }

  update(dt: number, input: PlayerInput): void {
    const parts = Math.max(1, Math.ceil(dt / MAX_STEP - 1e-6))
    for (let i = 0; i < parts; i++) this.tick(dt / parts, input)
    this.reportLeft -= dt
    if (this.reportLeft <= 0) {
      this.reportLeft = Math.max(0, this.reportLeft + REPORT_EVERY)
      this.report()
    }
  }

  private tick(dt: number, input: PlayerInput): void {
    this.local += dt
    this.snap = { ...this.snap, phaseLeft: Math.max(0, this.snap.phaseLeft - dt) }
    if (!this.me.alive) {
      this.me = { ...this.me, respawnLeft: Math.max(0, this.me.respawnLeft - dt), yaw: input.yaw }
      return
    }
    const playing = this.snap.phase === 'playing'
    const inp = playing ? input : { ...input, forward: 0, strafe: 0, jump: false, fire: false, slime: false }
    const step = stepActor(this.me, inp, dt, this.env(), playing)
    this.me = step.actor
    const own: GameEvent[] = step.moveEvents.map((what) => ({ k: 'move', id: this.selfId, what }))
    if (step.weaponEvents.includes('reload')) {
      own.push({ k: 'reload', id: this.selfId })
      this.send({ t: 'reload' })
    }
    if (step.shot) {
      const viewTime = this.viewTime
      // Сначала положение, потом выстрел: создатель проверяет одно по другому.
      this.report()
      this.send({ t: 'shot', shot: step.shot, viewTime })
      const ends = previewShot(this.map, this.targets(viewTime), this.selfId, step.shot)
      own.push({ k: 'shot', id: this.selfId, weapon: step.shot.weapon, origin: step.shot.origin, ends })
    }
    if (own.length > 0) this.events = [...this.events, ...own]
  }

  private targets(t: number): readonly { readonly id: number; readonly pose: Pose }[] {
    return [...this.tracks].flatMap(([id, track]) => {
      const p = track.at(t)
      const team = this.roster.get(id)?.team
      if (!p || !p.snap.alive || team === this.me.team) return []
      return [{ id, pose: { pos: p.snap.pos, form: p.snap.form, submerged: p.snap.submerged } }]
    })
  }

  private report(): void {
    const { me } = this
    if (!me.alive || this.snap.phase !== 'playing') return
    this.send({
      t: 'state',
      report: {
        epoch: me.epoch,
        pos: me.move.pos,
        vel: me.move.vel,
        yaw: me.yaw,
        pitch: me.pitch,
        form: me.move.form,
        climb: me.move.climb,
        weapon: me.weapon.current,
      },
    })
  }

  // ---------- Кадр ----------

  private view(id: number, r: RosterEntry, t: number): ActorView | null {
    const p = this.tracks.get(id)?.at(t)
    if (!p) return null
    const s = p.snap
    return {
      id,
      name: r.bot ? botName(r.name) : r.name,
      team: r.team,
      isSelf: false,
      isBot: r.bot,
      alive: s.alive,
      pos: s.pos,
      yaw: s.yaw,
      pitch: s.pitch,
      speed: p.speed,
      grounded: s.grounded || s.climb >= 0,
      form: s.form,
      submerged: s.submerged,
      wall: s.climb >= 0 ? (this.paint.surfaces.list[s.climb]?.n ?? null) : null,
      weapon: s.weapon,
      shielded: s.shielded,
      stats: { kills: s.kills, deaths: s.deaths, painted: s.painted },
    }
  }

  private selfView(): ActorView {
    const { me } = this
    return {
      id: me.id,
      name: me.name,
      team: me.team,
      isSelf: true,
      isBot: false,
      alive: me.alive,
      pos: me.move.pos,
      yaw: me.yaw,
      pitch: me.pitch,
      speed: Math.hypot(me.move.vel.x, me.move.vel.z),
      grounded: me.move.grounded,
      form: me.move.form,
      submerged: isSubmerged(me.move),
      wall: null,
      weapon: me.weapon.current,
      shielded: me.protectLeft > 0,
      stats: me.stats,
    }
  }

  private score(): MatchScore {
    const { mode, goal } = this.rules
    const { points } = this.snap
    return mode === 'paint' ? { mode, goal, holder: 0, ...shareOf(this.paint) } : { mode, goal, ...points }
  }

  frame(): Frame {
    const t = this.viewTime
    const others = [...this.roster.values()]
      .filter((r) => r.id !== this.selfId)
      .map((r) => this.view(r.id, r, t))
      .filter((v): v is ActorView => v !== null)
    return {
      phase: this.snap.phase,
      phaseLeft: this.snap.phaseLeft,
      map: this.map,
      score: this.score(),
      coverage: this.paint.coverage(),
      actors: [this.selfView(), ...others],
      self: selfOfActor(this.me),
      paint: this.paint,
    }
  }

  drain(): readonly GameEvent[] {
    const out = this.events
    this.events = []
    return out
  }

  dispose(): void {
    this.events = []
  }
}
