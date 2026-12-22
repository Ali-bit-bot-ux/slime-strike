import type { GameEvent, Phase } from '../core/events'
import { PAINT } from '../core/config'
import type { MoveEvent } from '../core/movement'
import type { Stamp } from '../core/paint'
import type { EndKind, PelletEnd } from '../core/shots'
import type { WeaponId } from '../core/weapons'
import { int, list, listOf, num, pack3, vec3 } from './check'

const MOVES: readonly MoveEvent[] = ['jump', 'land', 'eject', 'enter', 'leave']
const PHASES: readonly Phase[] = ['countdown', 'playing', 'ended']
const MAX_ID = 1e6
const STAMP_LIMIT = 100 * PAINT.quant

const endToWire = (e: PelletEnd): readonly number[] => [...pack3(e.point, 100), ...pack3(e.normal, 100), e.kind]
const stampToWire = (s: Stamp): readonly number[] => [s.x, s.y, s.z, s.r, s.seed, s.team]

/** События превращаются в короткие списки чисел: первый элемент — вид события. */
export const eventToWire = (e: GameEvent): readonly unknown[] => {
  switch (e.k) {
    case 'shot':
      return ['s', e.id, e.weapon, pack3(e.origin, 100), e.ends.map(endToWire)]
    case 'paint':
      return ['p', e.stamps.map(stampToWire)]
    case 'hit':
      return ['h', e.by, e.to, e.amount, e.head ? 1 : 0]
    case 'kill':
      return ['k', e.by, e.to, e.weapon, e.head ? 1 : 0]
    case 'spawn':
      return ['b', e.id]
    case 'move':
      return ['m', e.id, MOVES.indexOf(e.what)]
    case 'reload':
      return ['r', e.id]
    case 'phase':
      return ['f', PHASES.indexOf(e.phase)]
  }
}

const readEnd = (v: unknown): PelletEnd | null => {
  const raw = list(v, 7)
  if (!raw || raw.length !== 7) return null
  const point = vec3(raw.slice(0, 3), 200)
  const normal = vec3(raw.slice(3, 6), 1.01)
  const kind = int(raw[6], 0, 2)
  return point && normal && kind !== null ? { point, normal, kind: kind as EndKind } : null
}

const readStamp = (v: unknown): Stamp | null => {
  const raw = list(v, 6)
  if (!raw || raw.length !== 6) return null
  const x = int(raw[0], -STAMP_LIMIT, STAMP_LIMIT)
  const y = int(raw[1], -STAMP_LIMIT, STAMP_LIMIT)
  const z = int(raw[2], -STAMP_LIMIT, STAMP_LIMIT)
  const r = int(raw[3], 1, PAINT.maxRadius * PAINT.quant)
  const seed = int(raw[4], 0, 0xffff)
  const team = raw[5]
  if (x === null || y === null || z === null || r === null || seed === null) return null
  return team === 1 || team === 2 ? { x, y, z, r, seed, team } : null
}

const readShot = (raw: readonly unknown[]): GameEvent | null => {
  const id = int(raw[1], 0, MAX_ID)
  const weapon = int(raw[2], 0, 2)
  const origin = vec3(raw[3], 200)
  const ends = listOf(raw[4], 12, readEnd)
  return id !== null && weapon !== null && origin && ends ? { k: 'shot', id, weapon: weapon as WeaponId, origin, ends } : null
}

const readPair = (raw: readonly unknown[]): GameEvent | null => {
  const by = int(raw[1], 0, MAX_ID)
  const to = int(raw[2], 0, MAX_ID)
  const head = raw[4] === 1
  if (by === null || to === null) return null
  if (raw[0] === 'h') {
    const amount = num(raw[3], 0, 1000)
    return amount === null ? null : { k: 'hit', by, to, amount, head }
  }
  const weapon = int(raw[3], 0, 2)
  return weapon === null ? null : { k: 'kill', by, to, weapon: weapon as WeaponId, head }
}

const readSimple = (raw: readonly unknown[]): GameEvent | null => {
  if (raw[0] === 'f') {
    const phase = PHASES[int(raw[1], 0, 2) ?? -1]
    return phase ? { k: 'phase', phase } : null
  }
  const id = int(raw[1], 0, MAX_ID)
  if (id === null) return null
  if (raw[0] === 'b') return { k: 'spawn', id }
  if (raw[0] === 'r') return { k: 'reload', id }
  const what = MOVES[int(raw[2], 0, MOVES.length - 1) ?? -1]
  return raw[0] === 'm' && what ? { k: 'move', id, what } : null
}

export const eventFromWire = (v: unknown): GameEvent | null => {
  const raw = list(v, 5)
  if (!raw) return null
  if (raw[0] === 's') return readShot(raw)
  if (raw[0] === 'p') {
    const stamps = listOf(raw[1], 256, readStamp)
    return stamps && { k: 'paint', stamps }
  }
  if (raw[0] === 'h' || raw[0] === 'k') return readPair(raw)
  return readSimple(raw)
}
