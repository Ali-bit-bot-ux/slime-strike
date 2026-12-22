import { SLIME } from './config'
import { hash2 } from './rng'
import type { Vec3 } from './vec'
import { addScaled, approach, clamp, cross, normalize, vec } from './vec'

export type WeaponId = 0 | 1 | 2
export const WEAPON_IDS: readonly WeaponId[] = [0, 1, 2]

export interface WeaponSpec {
  readonly name: string
  readonly mag: number
  readonly reserve: number
  readonly interval: number
  readonly reload: number
  readonly pellets: number
  readonly damage: number
  readonly headFactor: number
  readonly range: number
  /** Урон падает линейно от falloff[0] до falloff[1] метров к доле falloff[2]. */
  readonly falloff: readonly [number, number, number]
  readonly spread: {
    readonly base: number
    readonly move: number
    readonly air: number
    readonly perShot: number
    readonly max: number
    readonly recover: number
  }
  /** Отдача: подъём и увод вбок по номеру выстрела в очереди. */
  readonly recoil: readonly (readonly [number, number])[]
  readonly recoilReturn: number
  readonly paint: number
}

export const WEAPONS: readonly [WeaponSpec, WeaponSpec, WeaponSpec] = [
  {
    name: 'Плюйкалаш',
    mag: 30,
    reserve: 90,
    interval: 0.1,
    reload: 1.7,
    pellets: 1,
    damage: 18,
    headFactor: 1.8,
    range: 60,
    falloff: [16, 34, 0.65],
    spread: { base: 0.006, move: 0.016, air: 0.05, perShot: 0.0035, max: 0.045, recover: 0.09 },
    recoil: [
      [0.006, 0], [0.01, 0.001], [0.013, -0.002], [0.014, 0.002], [0.013, 0.004], [0.011, 0.006], [0.008, 0.008],
      [0.005, 0.009], [0.003, 0.006], [0.003, -0.005], [0.002, -0.01], [0.002, -0.011], [0.003, -0.009], [0.002, 0.004],
      [0.002, 0.009],
    ],
    recoilReturn: 0.32,
    paint: 0.72,
  },
  {
    name: 'Бабахалка',
    mag: 6,
    reserve: 24,
    interval: 0.85,
    reload: 2.1,
    pellets: 8,
    damage: 14,
    headFactor: 1.35,
    range: 22,
    falloff: [6, 15, 0.15],
    spread: { base: 0.062, move: 0.008, air: 0.03, perShot: 0, max: 0.1, recover: 0.2 },
    recoil: [[0.05, 0.004], [0.05, -0.006]],
    recoilReturn: 0.22,
    paint: 0.68,
  },
  {
    name: 'Соломинка',
    mag: 5,
    reserve: 15,
    interval: 1.25,
    reload: 2.4,
    pellets: 1,
    damage: 80,
    headFactor: 2,
    range: 90,
    falloff: [90, 91, 1],
    spread: { base: 0, move: 0.03, air: 0.09, perShot: 0, max: 0.1, recover: 0.2 },
    recoil: [[0.06, 0.006], [0.06, -0.006]],
    recoilReturn: 0.16,
    paint: 0.62,
  },
]

export const SWITCH_TIME = 0.35
const RUN_SPEED_REF = 5.8

type Triple = readonly [number, number, number]

export interface WeaponState {
  readonly current: WeaponId
  readonly mag: Triple
  readonly reserve: Triple
  readonly cooldown: number
  readonly reloadLeft: number
  readonly switchLeft: number
  readonly bloom: number
  readonly kickPitch: number
  readonly kickYaw: number
  readonly burst: number
  readonly sinceShot: number
  readonly seq: number
}

export interface WeaponInput {
  readonly fire: boolean
  readonly reload: boolean
  readonly select: WeaponId
}

export interface WeaponContext {
  /** Человеческая форма и матч идёт. */
  readonly canFire: boolean
  /** Сидит в своей краске: патроны пополняются. */
  readonly refill: boolean
  readonly speed: number
  readonly airborne: boolean
}

export type WeaponEvent = 'fire' | 'reload' | 'reloaded' | 'switch' | 'dry'

export interface WeaponResult {
  readonly state: WeaponState
  readonly fired: boolean
  /** Разброс этого выстрела, радиан. */
  readonly spread: number
  readonly events: readonly WeaponEvent[]
}

export const createWeaponState = (current: WeaponId = 0): WeaponState => ({
  current,
  mag: [WEAPONS[0].mag, WEAPONS[1].mag, WEAPONS[2].mag],
  reserve: [WEAPONS[0].reserve, WEAPONS[1].reserve, WEAPONS[2].reserve],
  cooldown: 0,
  reloadLeft: 0,
  switchLeft: 0,
  bloom: 0,
  kickPitch: 0,
  kickYaw: 0,
  burst: 0,
  sinceShot: 9,
  seq: 0,
})

const withIndex = (t: Triple, i: WeaponId, v: number): Triple => [i === 0 ? v : t[0], i === 1 ? v : t[1], i === 2 ? v : t[2]]

export const currentSpread = (s: WeaponState, speed: number, airborne: boolean): number => {
  const sp = WEAPONS[s.current].spread
  const moving = clamp(speed / RUN_SPEED_REF, 0, 1)
  return Math.min(sp.max + (airborne ? sp.air : 0), sp.base + sp.move * moving * moving + (airborne ? sp.air : 0) + s.bloom)
}

/** Границы разброса, которым хост верит от клиента. */
export const spreadBounds = (w: WeaponId): readonly [number, number] => {
  const sp = WEAPONS[w].spread
  return [sp.base, sp.max + sp.air]
}

const refillAmmo = (s: WeaponState, dt: number): WeaponState => {
  const k = dt / SLIME.refillTime
  const grow = (now: Triple, cap: (w: WeaponSpec) => number): Triple => [
    Math.min(cap(WEAPONS[0]), now[0] + cap(WEAPONS[0]) * k),
    Math.min(cap(WEAPONS[1]), now[1] + cap(WEAPONS[1]) * k),
    Math.min(cap(WEAPONS[2]), now[2] + cap(WEAPONS[2]) * k),
  ]
  return { ...s, mag: grow(s.mag, (w) => w.mag), reserve: grow(s.reserve, (w) => w.reserve), reloadLeft: 0 }
}

const finishReload = (s: WeaponState): WeaponState => {
  const w = s.current
  const need = WEAPONS[w].mag - Math.floor(s.mag[w])
  const take = Math.min(need, Math.floor(s.reserve[w]))
  return {
    ...s,
    reloadLeft: 0,
    mag: withIndex(s.mag, w, Math.floor(s.mag[w]) + take),
    reserve: withIndex(s.reserve, w, s.reserve[w] - take),
  }
}

/** Таймеры и плавный возврат прицела после отдачи. */
const tickTimers = (s: WeaponState, dt: number): WeaponState => {
  const spec = WEAPONS[s.current]
  const calm = s.sinceShot > spec.interval * 1.15
  const back = calm ? spec.recoilReturn * dt : 0
  const total = Math.hypot(s.kickPitch, s.kickYaw)
  const keep = total > 0 ? Math.max(0, total - back) / total : 0
  return {
    ...s,
    cooldown: Math.max(-dt, s.cooldown - dt),
    switchLeft: Math.max(0, s.switchLeft - dt),
    bloom: approach(s.bloom, 0, spec.spread.recover * dt * (calm ? 1 : 0.15)),
    kickPitch: s.kickPitch * keep,
    kickYaw: s.kickYaw * keep,
    burst: s.sinceShot > 0.3 ? 0 : s.burst,
    sinceShot: s.sinceShot + dt,
  }
}

const shoot = (s: WeaponState): WeaponState => {
  const spec = WEAPONS[s.current]
  const kick = spec.recoil[s.burst < spec.recoil.length ? s.burst : spec.recoil.length - 1 - (s.burst % 6)]!
  return {
    ...s,
    mag: withIndex(s.mag, s.current, s.mag[s.current] - 1),
    cooldown: s.cooldown + spec.interval,
    bloom: Math.min(spec.spread.max, s.bloom + spec.spread.perShot),
    kickPitch: Math.min(0.2, s.kickPitch + kick[0]),
    kickYaw: s.kickYaw + kick[1],
    burst: s.burst + 1,
    sinceShot: 0,
    seq: (s.seq + 1) & 0xffff,
  }
}

const canReload = (s: WeaponState): boolean =>
  s.reloadLeft <= 0 && s.mag[s.current] < WEAPONS[s.current].mag && s.reserve[s.current] >= 1

/** Один шаг оружия: смена, перезарядка, пополнение, выстрел. */
export const stepWeapon = (start: WeaponState, inp: WeaponInput, ctx: WeaponContext, dt: number): WeaponResult => {
  const events: WeaponEvent[] = []
  let s = tickTimers(start, dt)
  if (inp.select !== s.current) {
    s = { ...s, current: inp.select, reloadLeft: 0, switchLeft: SWITCH_TIME, bloom: 0, burst: 0 }
    events.push('switch')
  }
  if (ctx.refill) s = refillAmmo(s, dt)
  if (s.reloadLeft > 0) {
    const left = s.reloadLeft - dt
    s = left > 0 ? { ...s, reloadLeft: left } : finishReload(s)
    if (left <= 0) events.push('reloaded')
  }
  const ready = ctx.canFire && s.switchLeft <= 0
  const empty = s.mag[s.current] < 1
  if (ready && canReload(s) && (inp.reload || (inp.fire && empty))) {
    s = { ...s, reloadLeft: WEAPONS[s.current].reload }
    events.push('reload')
  }
  const wants = ready && inp.fire && s.cooldown <= 0 && s.reloadLeft <= 0
  if (wants && empty) {
    events.push('dry')
    return { state: { ...s, cooldown: 0.3 }, fired: false, spread: 0, events }
  }
  if (!wants) return { state: s, fired: false, spread: 0, events }
  const spread = currentSpread(s, ctx.speed, ctx.airborne)
  events.push('fire')
  return { state: shoot(s), fired: true, spread, events }
}

/**
 * Направление дробинки. Зерно общее, поэтому стрелок сразу видит тот же разброс,
 * что посчитает создатель комнаты.
 */
export const pelletDir = (dir: Vec3, spread: number, seed: number, index: number): Vec3 => {
  if (spread <= 0) return dir
  const h = hash2(seed, index)
  const angle = ((h & 0xffff) / 65536) * Math.PI * 2
  const radius = Math.sqrt((h >>> 16) / 65536) * spread
  const right = normalize(cross(dir, Math.abs(dir.y) > 0.99 ? vec(1, 0, 0) : vec(0, 1, 0)))
  const up = cross(right, dir)
  return normalize(addScaled(addScaled(dir, right, Math.cos(angle) * radius), up, Math.sin(angle) * radius))
}

export const damageAt = (w: WeaponId, dist: number, head: boolean): number => {
  const spec = WEAPONS[w]
  const [from, to, min] = spec.falloff
  const k = dist <= from ? 1 : dist >= to ? min : 1 - ((dist - from) / (to - from)) * (1 - min)
  return spec.damage * k * (head ? spec.headFactor : 1)
}
