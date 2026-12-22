import { fitUnderCeiling, moveBody } from './collide'
import type { WallContact } from './collide'
import type { Team } from './config'
import { PLAYER, SLIME } from './config'
import type { ArenaMap } from './map'
import type { PaintField } from './paint'
import type { Vec3 } from './vec'
import { ZERO, dot, length, scale, vec } from './vec'

export type Form = 'human' | 'slime' | 'exiting'
export type Footing = 'none' | 'own' | 'enemy'

export interface MoveState {
  readonly pos: Vec3
  readonly vel: Vec3
  readonly grounded: boolean
  readonly ground: number
  readonly form: Form
  /** Сколько осталось до конца выхода из слизи. */
  readonly exitLeft: number
  /** Сколько времени слизь не касается своей краски. */
  readonly airTime: number
  /** Поверхность стены, по которой ползём, или -1. */
  readonly climb: number
  readonly footing: Footing
}

export interface MoveInput {
  readonly forward: number
  readonly strafe: number
  readonly yaw: number
  readonly jump: boolean
  readonly slime: boolean
}

export interface MoveEnv {
  readonly map: ArenaMap
  readonly paint: PaintField
  readonly team: Team
}

export type MoveEvent = 'jump' | 'land' | 'eject' | 'enter' | 'leave'

export interface MoveResult {
  readonly state: MoveState
  readonly events: readonly MoveEvent[]
}

export const createMoveState = (pos: Vec3): MoveState => ({
  pos,
  vel: ZERO,
  grounded: true,
  ground: 0,
  form: 'human',
  exitLeft: 0,
  airTime: 0,
  climb: -1,
  footing: 'none',
})

/** Слизь спрятана в краске: пули её не задевают. */
export const isSubmerged = (s: MoveState): boolean =>
  s.form === 'slime' && (s.climb >= 0 || (s.grounded && s.footing === 'own'))

export const bodyHeight = (form: Form): number => (form === 'slime' ? PLAYER.slimeHeight : PLAYER.height)
export const eyeHeight = (form: Form): number => (form === 'slime' ? PLAYER.slimeEye : PLAYER.eye)

const PROBES: readonly (readonly [number, number])[] = [[0, 0], [0.25, 0], [-0.25, 0], [0, 0.25], [0, -0.25]]

/** На чьей краске стоим: пять проб, чтобы одна капля ничего не решала. */
export const footingAt = (env: MoveEnv, pos: Vec3, ground: number): Footing => {
  if (ground < 0) return 'none'
  let own = 0
  let enemy = 0
  for (const [dx, dz] of PROBES) {
    const c = env.paint.sampleTop(ground, { x: pos.x + dx, y: pos.y, z: pos.z + dz })
    if (c === env.team) own++
    else if (c !== 0) enemy++
  }
  if (own >= 2) return 'own'
  return enemy >= 3 ? 'enemy' : 'none'
}

/** Стена, в которую упёрлись, закрашена нашей краской? */
const ownWall = (env: MoveEnv, pos: Vec3, walls: readonly WallContact[]): number => {
  for (const w of walls) {
    const id = env.paint.surfaces.byFace[w.solid * 6 + w.face]!
    if (id < 0) continue
    const low = env.paint.samplePoint(id, { ...pos, y: pos.y + 0.12 })
    const high = env.paint.samplePoint(id, { ...pos, y: pos.y + 0.4 })
    if (low === env.team || high === env.team) return id
  }
  return -1
}

const wishDir = (inp: MoveInput): Vec3 => {
  const sin = Math.sin(inp.yaw)
  const cos = Math.cos(inp.yaw)
  const raw = vec(-sin * inp.forward + cos * inp.strafe, 0, -cos * inp.forward - sin * inp.strafe)
  const len = length(raw)
  return len > 1 ? scale(raw, 1 / len) : raw
}

const groundVelocity = (s: MoveState, wish: Vec3, speed: number, dt: number): Vec3 => {
  const active = wish.x !== 0 || wish.z !== 0
  const rate = (s.grounded ? (active ? PLAYER.groundAccel : PLAYER.groundFriction) : active ? PLAYER.airAccel : 2) * dt
  const tx = wish.x * speed - s.vel.x
  const tz = wish.z * speed - s.vel.z
  const gap = Math.hypot(tx, tz)
  const k = gap <= rate || gap === 0 ? 1 : rate / gap
  return vec(s.vel.x + tx * k, s.vel.y, s.vel.z + tz * k)
}

const speedFor = (s: MoveState): number => {
  if (s.form === 'slime') return PLAYER.slimeSpeed
  const base = s.form === 'exiting' ? PLAYER.runSpeed * PLAYER.exitFactor : PLAYER.runSpeed
  return s.footing === 'enemy' ? base * PLAYER.enemyPaintFactor : base
}

const startExit = (s: MoveState, pop: number, push: Vec3 = ZERO): MoveState => ({
  ...s,
  form: 'exiting',
  exitLeft: SLIME.exitTime,
  climb: -1,
  airTime: 0,
  vel: vec(s.vel.x * 0.4 + push.x, Math.max(pop, s.vel.y * 0.5), s.vel.z * 0.4 + push.z),
  grounded: pop > 0 ? false : s.grounded,
})

/** Переходы формы до перемещения: вход по Shift, выход по отпусканию, выбрасывание. */
const updateForm = (s: MoveState, inp: MoveInput, env: MoveEnv, dt: number, events: MoveEvent[]): MoveState => {
  if (s.form === 'exiting') {
    const exitLeft = s.exitLeft - dt
    return exitLeft > 0 ? { ...s, exitLeft } : { ...s, form: 'human', exitLeft: 0 }
  }
  if (s.form === 'human') {
    if (!inp.slime || !s.grounded || s.footing !== 'own') return s
    events.push('enter')
    return { ...s, form: 'slime', airTime: 0 }
  }
  if (!inp.slime) {
    events.push('leave')
    const out = startExit(s, 0)
    return { ...out, pos: fitUnderCeiling(env.map, s.pos, PLAYER.height) }
  }
  if (s.grounded && s.climb < 0 && s.footing !== 'own') {
    events.push('eject')
    return startExit(s, SLIME.ejectPop)
  }
  if (!s.grounded && s.climb < 0 && s.airTime > SLIME.airGrace) {
    events.push('leave')
    return startExit(s, 0)
  }
  return s
}

/** Можно ли ползти выше: краска продолжается или впереди край, через который переваливаемся. */
const canClimbUp = (s: MoveState, env: MoveEnv): boolean => {
  const surface = env.paint.surfaces.list[s.climb]!
  const solid = env.map.solids[surface.solid]!
  const head = { ...s.pos, y: s.pos.y + 0.5 }
  const v = head.y - surface.origin.y
  if (v < surface.height) return env.paint.samplePoint(s.climb, head) === env.team
  return solid.max.y <= surface.origin.y + surface.height + 0.01
}

/** Скорость при ползании: вперёд к стене — вверх, вбок — вдоль, прочь — отцепиться. */
const climbVelocity = (s: MoveState, wish: Vec3, jump: boolean, env: MoveEnv): { vel: Vec3; climb: number } => {
  const n = env.paint.surfaces.list[s.climb]!.n
  const toward = -dot(wish, n)
  if (jump) return { vel: vec(n.x * 5, 6.4, n.z * 5), climb: -1 }
  if (toward < -0.5) return { vel: vec(n.x * 3, 0, n.z * 3), climb: -1 }
  const sp = PLAYER.climbSpeed
  const lateral = vec(wish.x + n.x * toward, 0, wish.z + n.z * toward)
  const rise = toward > 0 && !canClimbUp(s, env) ? 0 : toward * sp
  return { vel: vec(lateral.x * sp - n.x, rise, lateral.z * sp - n.z), climb: s.climb }
}

const freeVelocity = (s: MoveState, inp: MoveInput, wish: Vec3, dt: number, events: MoveEvent[]): Vec3 => {
  const flat = groundVelocity(s, wish, speedFor(s), dt)
  if (inp.jump && s.grounded && s.form !== 'exiting') {
    events.push('jump')
    const base = s.form === 'slime' ? PLAYER.slimeJumpSpeed : PLAYER.jumpSpeed
    const launch = s.footing === 'enemy' ? base * PLAYER.enemyPaintJumpFactor : base
    return { ...flat, y: launch - PLAYER.gravity * dt }
  }
  return { ...flat, y: Math.max(-PLAYER.maxFall, s.vel.y - PLAYER.gravity * dt) }
}

/** Что изменилось после столкновений: зацепились за стену, потеряли её или приземлились. */
const resolveContacts = (
  prev: MoveState,
  moved: MoveState,
  walls: readonly WallContact[],
  inp: MoveInput,
  env: MoveEnv,
  dt: number,
  events: MoveEvent[],
): MoveState => {
  const wall = inp.slime && moved.form !== 'exiting' ? ownWall(env, moved.pos, walls) : -1
  if (wall >= 0) {
    if (moved.form === 'human') events.push('enter')
    return { ...moved, form: 'slime', climb: wall, airTime: 0, grounded: false, ground: -1, footing: 'none' }
  }
  if (prev.climb >= 0 && moved.climb >= 0) {
    if (walls.length > 0 && !moved.grounded) {
      // Стену под слизью перекрасили.
      events.push('eject')
      const n = env.paint.surfaces.list[prev.climb]!.n
      return startExit(moved, 2, scale(n, 3))
    }
    // Дошли до верхнего края: переваливаемся через него.
    const n = env.paint.surfaces.list[prev.climb]!.n
    const over = moved.grounded ? moved.vel : vec(-n.x * 4, Math.min(3.2, Math.max(0, moved.vel.y)), -n.z * 4)
    return { ...moved, climb: -1, vel: over }
  }
  const touching = moved.grounded && moved.footing === 'own'
  return { ...moved, airTime: touching ? 0 : moved.airTime + dt }
}

/**
 * Один шаг движения. Чистая функция: по ней же игрок по сети двигается у себя без задержки.
 */
export const stepMovement = (start: MoveState, inp: MoveInput, dt: number, env: MoveEnv): MoveResult => {
  const events: MoveEvent[] = []
  const known: MoveState = { ...start, footing: start.grounded ? footingAt(env, start.pos, start.ground) : 'none' }
  const s = updateForm(known, inp, env, dt, events)
  const wish = wishDir(inp)
  const drive =
    s.climb >= 0
      ? climbVelocity(s, wish, inp.jump, env)
      : { vel: freeVelocity(s, inp, wish, dt, events), climb: -1 }
  // Средняя скорость за шаг: высота прыжка не зависит от FPS.
  const midY = drive.vel.y + (PLAYER.gravity * dt) / 2
  const useMid = s.climb < 0 && (!s.grounded || events.includes('jump'))
  const hit = moveBody(
    env.map,
    s.pos,
    useMid ? { ...drive.vel, y: midY } : drive.vel,
    dt,
    bodyHeight(s.form),
    s.grounded && drive.vel.y <= 0,
  )
  if (hit.grounded && !start.grounded && start.climb < 0 && start.vel.y < -2) events.push('land')
  const velY = useMid && !hit.grounded && hit.vel.y !== 0 ? drive.vel.y : hit.vel.y
  const moved: MoveState = {
    ...s,
    pos: hit.pos,
    vel: { ...hit.vel, y: velY },
    grounded: hit.grounded,
    ground: hit.ground,
    climb: drive.climb,
    footing: hit.grounded ? footingAt(env, hit.pos, hit.ground) : 'none',
  }
  return { state: resolveContacts(s, moved, hit.walls, inp, env, dt, events), events }
}
