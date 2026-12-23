import type { Actor, PlayerInput } from '../core/actor'
import type { Difficulty } from '../core/bot'
import type { Team } from '../core/config'
import type { GameEvent } from '../core/events'
import type { MapId } from '../core/map'
import type { ModeId } from '../core/mode'
import { goalFor } from '../core/mode'
import { BotSquad } from '../core/squad'
import { REMOTE_VIEW_DELAY, World } from '../core/world'
import type { ActorView, Frame } from './frame'
import { selfOfActor, viewOfActor } from './frame'
import type { Session } from './session'

export interface HumanSlot {
  readonly id: number
  readonly name: string
  readonly team: Team
}

export interface MatchSetup {
  readonly map: MapId
  readonly mode: ModeId
  readonly teamSize: number
  readonly difficulty: Difficulty
  readonly seed: number
  readonly duration?: number | undefined
  readonly goal?: number | undefined
}

export const HOST_ID = 1

/** Матч, который считает этот браузер: одиночная игра или комната создателя. */
export class HostSession implements Session {
  readonly selfId: number
  readonly world: World
  readonly squad: BotSquad
  private events: readonly GameEvent[]
  /** Комната по сети рассылает эти же события гостям. */
  onTick: ((events: readonly GameEvent[]) => void) | null = null

  /** self = null — показательный матч ботов для фона меню. */
  constructor(setup: MatchSetup, self: HumanSlot | null, guests: readonly HumanSlot[] = []) {
    const { map, mode, duration } = setup
    this.world = new World(setup.seed, { map, mode, duration, goal: setup.goal ?? goalFor(mode, setup.teamSize) })
    this.squad = new BotSquad(this.world, setup.difficulty, setup.seed)
    if (self) this.world.addActor(self.id, self.name, self.team, 'local')
    for (const g of guests) this.world.addActor(g.id, g.name, g.team, 'remote')
    this.squad.fill(setup.teamSize)
    this.selfId = self?.id ?? this.world.actors[0]!.id
    this.world.start()
    this.events = this.world.drainEvents()
  }

  update(dt: number, input: PlayerInput): void {
    this.world.step(dt, (a, d) => (a.control === 'local' ? input : this.squad.input(a, d)))
    const fresh = this.world.drainEvents()
    this.events = [...this.events, ...fresh]
    this.onTick?.(fresh)
  }

  private view(a: Actor): ActorView {
    const wall = a.move.climb >= 0 ? (this.world.paint.surfaces.list[a.move.climb]?.n ?? null) : null
    const v = viewOfActor(a, this.selfId, wall)
    if (a.control !== 'remote') return v
    const past = this.world.poseAt(a.id, this.world.time - REMOTE_VIEW_DELAY)
    return past ? { ...v, pos: past.pos, form: past.form, submerged: past.submerged } : v
  }

  frame(): Frame {
    const w = this.world
    return {
      phase: w.phase,
      phaseLeft: w.phaseLeft,
      map: w.map,
      score: w.score(),
      coverage: w.paint.coverage(),
      actors: w.actors.map((a) => this.view(a)),
      self: selfOfActor(w.actor(this.selfId) ?? w.actors[0]!),
      paint: w.paint,
    }
  }

  drain(): readonly GameEvent[] {
    const out = this.events
    this.events = []
    return out
  }

  dispose(): void {
    this.onTick = null
    this.events = []
  }
}
