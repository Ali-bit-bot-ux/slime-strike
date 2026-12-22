import { groundUnder, isFree } from '../core/collide'
import type { ShotRequest } from '../core/actor'
import { PLAYER, SLIME } from '../core/config'
import type { MoveEnv, MoveState } from '../core/movement'
import { eyeHeight, footingAt } from '../core/movement'
import type { Vec3 } from '../core/vec'
import { clamp, distance } from '../core/vec'
import type { WeaponId } from '../core/weapons'
import { WEAPONS, WEAPON_IDS, spreadBounds } from '../core/weapons'
import type { PlayerReport } from './protocol'

const MAX_SPEED = 11.5
const MAX_RISE = 9.5
const SLACK = 3
const ORIGIN_SLACK = 1.6
/** Запас очереди: сеть склеивает пакеты, и честные выстрелы приходят пачкой. */
const BURST: readonly number[] = [4, 1.6, 1.6]

/**
 * Проверяет игрока по сети: не быстрее возможного, не сквозь стены,
 * не чаще темпа оружия и не бесконечными патронами.
 */
export class PlayerGuard {
  private last: Vec3
  private lastTime: number
  private reachXZ = SLACK
  private reachY = SLACK
  private tokens: readonly number[] = BURST
  private shotTime: number
  private ammo: readonly number[] = WEAPON_IDS.map((w) => WEAPONS[w].mag + WEAPONS[w].reserve)

  constructor(pos: Vec3, time: number) {
    this.last = pos
    this.lastTime = time
    this.shotTime = time
  }

  /** Состояние, которому можно верить, или null, если такое движение невозможно. */
  move(r: PlayerReport, env: MoveEnv, time: number): MoveState | null {
    const dt = clamp(time - this.lastTime, 0, 1)
    this.lastTime = time
    this.reachXZ = Math.min(SLACK + MAX_SPEED * 0.3, this.reachXZ + MAX_SPEED * dt)
    this.reachY = Math.min(SLACK + PLAYER.maxFall * 0.3, this.reachY + MAX_RISE * dt)
    const flat = Math.hypot(r.pos.x - this.last.x, r.pos.z - this.last.z)
    const rise = r.pos.y - this.last.y
    const inside = Math.abs(r.pos.x) <= env.map.halfX && Math.abs(r.pos.z) <= env.map.halfZ && r.pos.y >= -0.05 && r.pos.y < 12
    if (!inside || flat > this.reachXZ || rise > this.reachY) return null
    if (!isFree(env.map, { ...r.pos, y: r.pos.y + 0.1 }, PLAYER.half - 0.12, 0.4)) return null
    this.reachXZ -= flat
    this.reachY -= Math.max(0, rise)
    this.last = r.pos
    const state = this.stateOf(r, env)
    if (state.form === 'slime' && (state.climb >= 0 || state.footing === 'own')) this.refill(dt)
    return state
  }

  /** Краску под слизью создатель смотрит у себя: притвориться спрятанным нельзя. */
  private stateOf(r: PlayerReport, env: MoveEnv): MoveState {
    const ground = r.vel.y > 0.5 ? -1 : groundUnder(env.map, r.pos)
    const climb = r.form === 'slime' && this.onOwnWall(r, env) ? r.climb : -1
    return {
      pos: r.pos,
      vel: r.vel,
      grounded: ground >= 0,
      ground,
      form: r.form,
      exitLeft: 0,
      airTime: 0,
      climb,
      footing: footingAt(env, r.pos, ground),
    }
  }

  private onOwnWall(r: PlayerReport, env: MoveEnv): boolean {
    const s = env.paint.surfaces.list[r.climb]
    if (!s || s.n.y !== 0) return false
    const gap = (r.pos.x - s.origin.x) * s.n.x + (r.pos.z - s.origin.z) * s.n.z
    if (gap < 0 || gap > PLAYER.half + 0.25) return false
    return [0.12, 0.4].some((y) => env.paint.samplePoint(s.id, { ...r.pos, y: r.pos.y + y }) === env.team)
  }

  private refill(dt: number): void {
    this.ammo = this.ammo.map((n, w) => {
      const cap = WEAPONS[w as WeaponId].mag + WEAPONS[w as WeaponId].reserve
      return Math.min(cap, n + (cap * dt * 1.2) / SLIME.refillTime + 0.05)
    })
  }

  /** Выстрел с исправленным разбросом или null, если он невозможен. */
  shot(s: ShotRequest, body: MoveState, time: number): ShotRequest | null {
    const dt = clamp(time - this.shotTime, 0, 5)
    this.shotTime = time
    this.tokens = this.tokens.map((n, w) => Math.min(BURST[w]!, n + (dt * 1.08) / WEAPONS[w as WeaponId].interval))
    const eye = { ...body.pos, y: body.pos.y + eyeHeight('human') }
    if (this.tokens[s.weapon]! < 1 || this.ammo[s.weapon]! < 1 || distance(s.origin, eye) > ORIGIN_SLACK) return null
    const spend = (list: readonly number[]) => list.map((n, w) => (w === s.weapon ? n - 1 : n))
    this.tokens = spend(this.tokens)
    this.ammo = spend(this.ammo)
    const [lo, hi] = spreadBounds(s.weapon)
    return { ...s, spread: clamp(s.spread, lo, hi) }
  }

  /** После появления или возврата на место отсчёт начинается заново. */
  reset(pos: Vec3, time: number, fullAmmo: boolean): void {
    this.last = pos
    this.lastTime = time
    this.reachXZ = SLACK
    this.reachY = SLACK
    if (fullAmmo) this.ammo = WEAPON_IDS.map((w) => WEAPONS[w].mag + WEAPONS[w].reserve)
  }
}
