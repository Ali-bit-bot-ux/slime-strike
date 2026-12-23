import type { ShotRequest } from '../core/actor'
import type { Difficulty } from '../core/bot'
import type { Team } from '../core/config'
import type { GameEvent, Phase } from '../core/events'
import type { MapId } from '../core/map'
import { mapIdOf } from '../core/maps'
import type { MatchScore, ModeId } from '../core/mode'
import { modeIdOf } from '../core/mode'
import type { Form } from '../core/movement'
import type { Vec3 } from '../core/vec'
import type { WeaponId } from '../core/weapons'
import type { Raw } from './check'
import { asObject, int, listOf, num, pack1, pack3, parseJson, vec3 } from './check'
import { eventFromWire, eventToWire } from './eventCodec'
import { cleanName } from './names'

/** Меняется при любой правке сообщений: разные версии игры не соединяются. */
export const PROTOCOL = 2
export const MAX_CLIENT_MESSAGE = 1024
export const MAX_HOST_MESSAGE = 64 * 1024
export const PAINT_CHUNK = 12000
/** Пределы одного сообщения с событиями: больше создатель делит на части, а гость не принимает. */
export const MAX_EVENTS = 256
export const MAX_STAMPS = 600
const WORLD_LIMIT = 100
const MAX_ACTORS = 12

export const FORMS: readonly Form[] = ['human', 'slime', 'exiting']
const PHASES: readonly Phase[] = ['countdown', 'playing', 'ended']
const LEVELS: readonly Difficulty[] = ['easy', 'normal', 'hard']

/** Состояние, которое игрок присылает о себе. */
export interface PlayerReport {
  readonly epoch: number
  readonly pos: Vec3
  readonly vel: Vec3
  readonly yaw: number
  readonly pitch: number
  readonly form: Form
  readonly climb: number
  readonly weapon: WeaponId
}

export type ClientMessage =
  | { readonly t: 'hello'; readonly version: number; readonly name: string }
  | { readonly t: 'swap' }
  | { readonly t: 'state'; readonly report: PlayerReport }
  | { readonly t: 'shot'; readonly shot: ShotRequest; readonly viewTime: number }
  | { readonly t: 'reload' }
  | { readonly t: 'resync' }
  | { readonly t: 'bye' }

export interface LobbyMember {
  readonly id: number
  readonly name: string
  readonly team: Team
}

export interface RosterEntry extends LobbyMember {
  readonly bot: boolean
}

export interface ActorSnap {
  readonly id: number
  readonly pos: Vec3
  readonly yaw: number
  readonly pitch: number
  readonly form: Form
  readonly climb: number
  readonly weapon: WeaponId
  readonly alive: boolean
  readonly grounded: boolean
  readonly shielded: boolean
  readonly submerged: boolean
  readonly hp: number
  readonly epoch: number
  readonly respawnLeft: number
  readonly kills: number
  readonly deaths: number
  readonly painted: number
}

/** Очки режима. В «Закрась всё» гость считает площадь сам, по своей копии краски. */
export type Points = Pick<MatchScore, 'lime' | 'berry' | 'holder'>

export interface Snapshot {
  readonly time: number
  readonly phase: Phase
  readonly phaseLeft: number
  readonly points: Points
  readonly actors: readonly ActorSnap[]
}

export type DenyReason = 'full' | 'version'

/** Что выбрано в лобби. */
export interface LobbyRules {
  readonly map: MapId
  readonly mode: ModeId
  readonly teamSize: number
  readonly difficulty: Difficulty
}

/** Правила идущего матча. */
export interface MatchRules {
  readonly map: MapId
  readonly mode: ModeId
  readonly goal: number
}

export type HostMessage =
  | { readonly t: 'welcome'; readonly id: number }
  | { readonly t: 'deny'; readonly why: DenyReason }
  | ({ readonly t: 'lobby'; readonly members: readonly LobbyMember[] } & LobbyRules)
  | { readonly t: 'start'; readonly rules: MatchRules; readonly snap: Snapshot; readonly roster: readonly RosterEntry[] }
  | { readonly t: 'roster'; readonly roster: readonly RosterEntry[] }
  | { readonly t: 'paint'; readonly index: number; readonly count: number; readonly data: string }
  | { readonly t: 'check'; readonly hash: number }
  | { readonly t: 'snap'; readonly snap: Snapshot }
  | { readonly t: 'events'; readonly list: readonly GameEvent[] }
  | { readonly t: 'stop' }
  | { readonly t: 'bye' }

const teamOf = (v: unknown): Team | null => (v === 1 || v === 2 ? v : null)
const weaponOf = (v: unknown): WeaponId | null => (v === 0 || v === 1 || v === 2 ? v : null)

// ---------- Клиент → создатель ----------

export const encodeClient = (m: ClientMessage): string => {
  if (m.t === 'state') {
    const r = m.report
    return JSON.stringify({
      t: 'state',
      e: r.epoch,
      p: pack3(r.pos),
      v: pack3(r.vel, 100),
      a: [pack1(r.yaw), pack1(r.pitch)],
      f: FORMS.indexOf(r.form),
      c: r.climb,
      w: r.weapon,
    })
  }
  if (m.t === 'shot') {
    const s = m.shot
    return JSON.stringify({
      t: 'shot',
      n: s.seq,
      w: s.weapon,
      o: pack3(s.origin),
      d: pack3(s.dir, 100000),
      s: pack1(s.spread, 100000),
      vt: pack1(m.viewTime),
    })
  }
  return JSON.stringify(m)
}

const readReport = (o: Raw): PlayerReport | null => {
  const epoch = int(o['e'], 0, 1e6)
  const pos = vec3(o['p'], WORLD_LIMIT)
  const vel = vec3(o['v'], WORLD_LIMIT)
  const angles = listOf(o['a'], 2, (x) => num(x, -1e5, 1e5))
  const form = FORMS[int(o['f'], 0, 2) ?? -1]
  const climb = int(o['c'], -1, 4096)
  const weapon = weaponOf(o['w'])
  if (epoch === null || !pos || !vel || angles?.length !== 2 || !form || climb === null || weapon === null) return null
  const pitch = num(angles[1], -1.6, 1.6)
  return pitch === null ? null : { epoch, pos, vel, yaw: angles[0]!, pitch, form, climb, weapon }
}

const readShot = (o: Raw): ClientMessage | null => {
  const seq = int(o['n'], 0, 0xffff)
  const weapon = weaponOf(o['w'])
  const origin = vec3(o['o'], WORLD_LIMIT)
  const dir = vec3(o['d'], 1.01)
  const spread = num(o['s'], 0, 1)
  const viewTime = num(o['vt'], -10, 1e6)
  if (seq === null || weapon === null || !origin || !dir || spread === null || viewTime === null) return null
  const len = Math.hypot(dir.x, dir.y, dir.z)
  if (len < 0.98 || len > 1.02) return null
  return { t: 'shot', shot: { seq, weapon, origin, dir, spread }, viewTime }
}

export const decodeClient = (data: unknown): ClientMessage | null => {
  const o = parseJson(data, MAX_CLIENT_MESSAGE)
  if (!o) return null
  switch (o['t']) {
    case 'hello': {
      const version = int(o['version'], 0, 1e6)
      return version === null ? null : { t: 'hello', version, name: cleanName(o['name']) || 'Желейка' }
    }
    case 'state': {
      const report = readReport(o)
      return report && { t: 'state', report }
    }
    case 'shot':
      return readShot(o)
    case 'swap':
    case 'reload':
    case 'resync':
    case 'bye':
      return { t: o['t'] }
    default:
      return null
  }
}

// ---------- Создатель → клиент ----------

const snapToWire = (s: Snapshot): Raw => ({
  T: pack1(s.time),
  ph: PHASES.indexOf(s.phase),
  l: pack1(s.phaseLeft, 100),
  // Без округления: по этим числам гость решает, кто победил.
  p: [s.points.lime, s.points.berry, s.points.holder],
  a: s.actors.map((a) => [
    a.id,
    ...pack3(a.pos, 100),
    pack1(a.yaw, 100),
    pack1(a.pitch, 100),
    FORMS.indexOf(a.form),
    (a.alive ? 1 : 0) | (a.grounded ? 2 : 0) | (a.shielded ? 4 : 0) | (a.submerged ? 8 : 0),
    a.climb,
    a.weapon,
    Math.ceil(a.hp),
    a.epoch,
    pack1(Math.max(0, a.respawnLeft), 10),
    a.kills,
    a.deaths,
    a.painted,
  ]),
})

const LIMITS: readonly (readonly [number, number])[] = [
  [0, 1e6], [-WORLD_LIMIT, WORLD_LIMIT], [-WORLD_LIMIT, WORLD_LIMIT], [-WORLD_LIMIT, WORLD_LIMIT], [-1e5, 1e5], [-2, 2],
  [0, 2], [0, 15], [-1, 4096], [0, 2], [0, 1000], [0, 1e6], [0, 60], [0, 1e5], [0, 1e5], [0, 1e8],
]

const readActor = (v: unknown): ActorSnap | null => {
  if (!Array.isArray(v) || v.length !== LIMITS.length) return null
  const n = v.map((x, i) => num(x, LIMITS[i]![0], LIMITS[i]![1]))
  if (n.includes(null)) return null
  const [id, x, y, z, yaw, pitch, form, flags, climb, weapon, hp, epoch, respawnLeft, kills, deaths, painted] = n as number[]
  const formName = FORMS[form!]
  const gun = weaponOf(weapon)
  if (!formName || gun === null || !Number.isInteger(id) || !Number.isInteger(climb)) return null
  return {
    id: id!, pos: { x: x!, y: y!, z: z! }, yaw: yaw!, pitch: pitch!, form: formName, climb: climb!, weapon: gun,
    alive: (flags! & 1) !== 0, grounded: (flags! & 2) !== 0, shielded: (flags! & 4) !== 0, submerged: (flags! & 8) !== 0,
    hp: hp!, epoch: epoch!, respawnLeft: respawnLeft!, kills: kills!, deaths: deaths!, painted: painted!,
  }
}

const readPoints = (v: unknown): Points | null => {
  const raw = listOf(v, 3, (x) => num(x, 0, 1e5))
  if (raw?.length !== 3) return null
  const holder = raw[2] === 0 ? 0 : teamOf(raw[2])
  return holder === null ? null : { lime: raw[0]!, berry: raw[1]!, holder }
}

const readRules = (v: unknown): MatchRules | null => {
  const o = asObject(v)
  const map = mapIdOf(o?.['map'])
  const mode = modeIdOf(o?.['mode'])
  const goal = int(o?.['goal'], 0, 10000)
  return map && mode && goal !== null ? { map, mode, goal } : null
}

const readSnap = (v: unknown): Snapshot | null => {
  const o = asObject(v)
  if (!o) return null
  const time = num(o['T'], 0, 1e6)
  const phase = PHASES[int(o['ph'], 0, 2) ?? -1]
  const phaseLeft = num(o['l'], 0, 3600)
  const points = readPoints(o['p'])
  const actors = listOf(o['a'], MAX_ACTORS, readActor)
  return time === null || !phase || phaseLeft === null || !points || !actors ? null : { time, phase, phaseLeft, points, actors }
}

const readMember = (v: unknown): LobbyMember | null => {
  const o = asObject(v)
  const id = int(o?.['id'], 0, 1e6)
  const team = teamOf(o?.['team'])
  const name = cleanName(o?.['name'])
  return id === null || team === null || !name ? null : { id, name, team }
}

const readRoster = (v: unknown): readonly RosterEntry[] | null =>
  listOf(v, MAX_ACTORS, (x) => {
    const m = readMember(x)
    return m && { ...m, bot: asObject(x)?.['bot'] === true }
  })

export const encodeHost = (m: HostMessage): string => {
  if (m.t === 'snap') return JSON.stringify({ t: 'snap', s: snapToWire(m.snap) })
  if (m.t === 'start') return JSON.stringify({ t: 'start', rules: m.rules, s: snapToWire(m.snap), roster: m.roster })
  if (m.t === 'events') return JSON.stringify({ t: 'events', l: m.list.map(eventToWire) })
  return JSON.stringify(m)
}

const readLobby = (o: Raw): HostMessage | null => {
  const members = listOf(o['members'], MAX_ACTORS, readMember)
  const teamSize = int(o['teamSize'], 1, 3)
  const difficulty = LEVELS.find((l) => l === o['difficulty'])
  const map = mapIdOf(o['map'])
  const mode = modeIdOf(o['mode'])
  return members && teamSize !== null && difficulty && map && mode ? { t: 'lobby', members, map, mode, teamSize, difficulty } : null
}

const readEvents = (o: Raw): HostMessage | null => {
  const events = listOf(o['l'], MAX_EVENTS, eventFromWire)
  if (!events) return null
  const stamps = events.reduce((n, e) => n + (e.k === 'paint' ? e.stamps.length : 0), 0)
  return stamps > MAX_STAMPS ? null : { t: 'events', list: events }
}

const readPaint = (o: Raw): HostMessage | null => {
  const count = int(o['count'], 1, 64)
  const index = int(o['index'], 0, 63)
  const data = o['data']
  if (count === null || index === null || index >= count) return null
  return typeof data === 'string' && data.length <= PAINT_CHUNK ? { t: 'paint', index, count, data } : null
}

export const decodeHost = (data: unknown): HostMessage | null => {
  const o = parseJson(data, MAX_HOST_MESSAGE)
  if (!o) return null
  switch (o['t']) {
    case 'welcome': {
      const id = int(o['id'], 0, 1e6)
      return id === null ? null : { t: 'welcome', id }
    }
    case 'deny':
      return { t: 'deny', why: o['why'] === 'version' ? 'version' : 'full' }
    case 'lobby':
      return readLobby(o)
    case 'start': {
      const snap = readSnap(o['s'])
      const roster = readRoster(o['roster'])
      const rules = readRules(o['rules'])
      return snap && roster && rules && { t: 'start', rules, snap, roster }
    }
    case 'roster': {
      const roster = readRoster(o['roster'])
      return roster && { t: 'roster', roster }
    }
    case 'paint':
      return readPaint(o)
    case 'check': {
      const hash = int(o['hash'], 0, 0xffffffff)
      return hash === null ? null : { t: 'check', hash }
    }
    case 'snap': {
      const snap = readSnap(o['s'])
      return snap && { t: 'snap', snap }
    }
    case 'events':
      return readEvents(o)
    case 'stop':
    case 'bye':
      return { t: o['t'] }
    default:
      return null
  }
}
