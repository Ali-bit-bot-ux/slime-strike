import type { PlayerInput } from '../src/core/actor'
import { IDLE_INPUT } from '../src/core/actor'
import type { Team } from '../src/core/config'
import { LIME } from '../src/core/config'
import type { MoveEnv, MoveEvent, MoveInput, MoveState } from '../src/core/movement'
import { createMoveState, stepMovement } from '../src/core/movement'
import { PaintField, makeStamp } from '../src/core/paint'
import type { Vec3 } from '../src/core/vec'
import { vec } from '../src/core/vec'
import { getArena } from '../src/core/world'

export const DT = 1 / 60

export const input = (over: Partial<PlayerInput> = {}): PlayerInput => ({ ...IDLE_INPUT, ...over })

export const makeEnv = (team: Team = LIME): MoveEnv => {
  const { map, surfaces } = getArena()
  return { map, paint: new PaintField(surfaces, map), team }
}

export const standAt = (x: number, y: number, z: number): MoveState => createMoveState(vec(x, y, z))

export const paintAt = (env: MoveEnv, p: Vec3, r: number, team: Team): number =>
  env.paint.stamp(makeStamp(p, r, 7, team))

export interface Run {
  readonly state: MoveState
  readonly events: readonly MoveEvent[]
  readonly path: readonly MoveState[]
}

export const run = (
  start: MoveState,
  inp: MoveInput | ((t: number, s: MoveState) => MoveInput),
  seconds: number,
  env: MoveEnv,
  dt = DT,
): Run => {
  let state = start
  const events: MoveEvent[] = []
  const path: MoveState[] = []
  for (let t = 0; t < seconds - 1e-9; t += dt) {
    const r = stepMovement(state, typeof inp === 'function' ? inp(t, state) : inp, dt, env)
    state = r.state
    events.push(...r.events)
    path.push(state)
  }
  return { state, events, path }
}

/** Смотрит в +X: с базы «Лайма» к центру. */
export const FACE_EAST = -Math.PI / 2
export const FACE_NORTH = 0
