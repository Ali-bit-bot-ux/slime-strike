import type { Actor, Stats } from '../core/actor'
import type { Team } from '../core/config'
import type { Phase } from '../core/events'
import type { ArenaMap } from '../core/map'
import type { MatchScore } from '../core/mode'
import type { MoveState } from '../core/movement'
import { isSubmerged } from '../core/movement'
import type { Coverage, PaintField } from '../core/paint'
import type { Vec3 } from '../core/vec'
import type { WeaponId, WeaponState } from '../core/weapons'
import { botName } from '../i18n'

/** Игрок глазами графики: только то, что нужно нарисовать. */
export interface ActorView {
  readonly id: number
  readonly name: string
  readonly team: Team
  readonly isSelf: boolean
  readonly isBot: boolean
  readonly alive: boolean
  readonly pos: Vec3
  readonly yaw: number
  readonly pitch: number
  readonly speed: number
  readonly grounded: boolean
  readonly form: MoveState['form']
  readonly submerged: boolean
  readonly wall: Vec3 | null
  readonly weapon: WeaponId
  readonly shielded: boolean
  readonly stats: Stats
}

/** Состояние своего игрока для камеры и интерфейса. */
export interface SelfView {
  readonly id: number
  readonly team: Team
  readonly alive: boolean
  readonly move: MoveState
  readonly yaw: number
  readonly pitch: number
  readonly weapon: WeaponState
  readonly hp: number
  readonly respawnLeft: number
  readonly shielded: boolean
}

export interface Frame {
  readonly phase: Phase
  readonly phaseLeft: number
  readonly map: ArenaMap
  readonly score: MatchScore
  readonly coverage: Coverage
  readonly actors: readonly ActorView[]
  readonly self: SelfView
  readonly paint: PaintField
}

export const viewOfActor = (a: Actor, selfId: number, wallNormal: Vec3 | null): ActorView => ({
  id: a.id,
  name: a.control === 'bot' ? botName(a.name) : a.name,
  team: a.team,
  isSelf: a.id === selfId,
  isBot: a.control === 'bot',
  alive: a.alive,
  pos: a.move.pos,
  yaw: a.yaw,
  pitch: a.pitch,
  speed: Math.hypot(a.move.vel.x, a.move.vel.y * 0.5, a.move.vel.z),
  grounded: a.move.grounded || a.move.climb >= 0,
  form: a.move.form,
  submerged: isSubmerged(a.move),
  wall: wallNormal,
  weapon: a.weapon.current,
  shielded: a.protectLeft > 0,
  stats: a.stats,
})

export const selfOfActor = (a: Actor): SelfView => ({
  id: a.id,
  team: a.team,
  alive: a.alive,
  move: a.move,
  yaw: a.yaw,
  pitch: a.pitch,
  weapon: a.weapon,
  hp: a.hp,
  respawnLeft: a.respawnLeft,
  shielded: a.protectLeft > 0,
})
