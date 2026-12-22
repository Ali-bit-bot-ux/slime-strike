import type { Team } from './config'
import { MATCH, PLAYER } from './config'
import type { MoveEnv, MoveEvent, MoveState } from './movement'
import { createMoveState, eyeHeight, isSubmerged, stepMovement } from './movement'
import type { Vec3 } from './vec'
import { lookDir } from './vec'
import type { WeaponEvent, WeaponId, WeaponState } from './weapons'
import { createWeaponState, stepWeapon } from './weapons'

export interface PlayerInput {
  readonly forward: number
  readonly strafe: number
  readonly yaw: number
  readonly pitch: number
  readonly jump: boolean
  readonly slime: boolean
  readonly fire: boolean
  readonly reload: boolean
  readonly weapon: WeaponId
}

export const IDLE_INPUT: PlayerInput = {
  forward: 0,
  strafe: 0,
  yaw: 0,
  pitch: 0,
  jump: false,
  slime: false,
  fire: false,
  reload: false,
  weapon: 0,
}

/** Кто управляет: этот браузер, бот или игрок по сети. */
export type Control = 'local' | 'bot' | 'remote'

export interface Stats {
  readonly kills: number
  readonly deaths: number
  /** Закрашенные клетки пола. */
  readonly painted: number
}

export interface Actor {
  readonly id: number
  readonly name: string
  readonly team: Team
  readonly control: Control
  readonly move: MoveState
  readonly weapon: WeaponState
  readonly yaw: number
  readonly pitch: number
  readonly hp: number
  readonly alive: boolean
  readonly respawnLeft: number
  readonly protectLeft: number
  readonly sinceHurt: number
  /** Растёт при каждом переносе игрока создателем: старые позиции из сети отбрасываются. */
  readonly epoch: number
  readonly stats: Stats
}

export interface ShotRequest {
  readonly seq: number
  readonly weapon: WeaponId
  readonly origin: Vec3
  readonly dir: Vec3
  readonly spread: number
}

export interface ActorStep {
  readonly actor: Actor
  readonly shot: ShotRequest | null
  readonly moveEvents: readonly MoveEvent[]
  readonly weaponEvents: readonly WeaponEvent[]
}

export const createActor = (id: number, name: string, team: Team, control: Control): Actor => ({
  id,
  name,
  team,
  control,
  move: createMoveState({ x: 0, y: 0, z: 0 }),
  weapon: createWeaponState(),
  yaw: 0,
  pitch: 0,
  hp: PLAYER.maxHp,
  alive: false,
  respawnLeft: 0,
  protectLeft: 0,
  sinceHurt: 99,
  epoch: 0,
  stats: { kills: 0, deaths: 0, painted: 0 },
})

export const placeActor = (a: Actor, pos: Vec3, yaw: number): Actor => ({
  ...a,
  move: createMoveState(pos),
  weapon: { ...createWeaponState(a.weapon.current), seq: a.weapon.seq },
  yaw,
  pitch: 0,
  hp: PLAYER.maxHp,
  alive: true,
  respawnLeft: 0,
  protectLeft: MATCH.spawnProtect,
  sinceHurt: 99,
  epoch: a.epoch + 1,
})

export const eyeOf = (m: MoveState): Vec3 => ({ ...m.pos, y: m.pos.y + eyeHeight(m.form) })

const regenerate = (a: Actor, dt: number): number => {
  const sub = isSubmerged(a.move)
  const delay = sub ? MATCH.slimeRegenDelay : MATCH.regenDelay
  if (a.sinceHurt < delay) return a.hp
  return Math.min(PLAYER.maxHp, a.hp + (sub ? MATCH.slimeRegenRate : MATCH.regenRate) * dt)
}

/** Здоровье и защита: считает только создатель комнаты. */
export const tickVitals = (a: Actor, dt: number): Actor => ({
  ...a,
  hp: regenerate(a, dt),
  sinceHurt: a.sinceHurt + dt,
  protectLeft: Math.max(0, a.protectLeft - dt),
})

/** Полный шаг одного игрока: движение, оружие и, возможно, выстрел. */
export const stepActor = (a: Actor, inp: PlayerInput, dt: number, env: MoveEnv, live: boolean): ActorStep => {
  const { state: move, events: moveEvents } = stepMovement(a.move, inp, dt, env)
  const human = move.form === 'human'
  const w = stepWeapon(
    a.weapon,
    { fire: inp.fire, reload: inp.reload, select: inp.weapon },
    {
      canFire: human && live,
      refill: isSubmerged(move),
      speed: Math.hypot(move.vel.x, move.vel.z),
      airborne: !move.grounded,
    },
    dt,
  )
  const actor: Actor = { ...a, move, weapon: w.state, yaw: inp.yaw, pitch: inp.pitch }
  if (!w.fired) return { actor, shot: null, moveEvents, weaponEvents: w.events }
  // Луч идёт по прицелу с учётом уже накопленной отдачи: что видишь, туда и летит.
  const dir = lookDir(inp.yaw + a.weapon.kickYaw, inp.pitch + a.weapon.kickPitch)
  const shot: ShotRequest = {
    seq: w.state.seq,
    weapon: w.state.current,
    origin: eyeOf(move),
    dir,
    spread: w.spread,
  }
  return { actor: { ...actor, protectLeft: 0 }, shot, moveEvents, weaponEvents: w.events }
}

