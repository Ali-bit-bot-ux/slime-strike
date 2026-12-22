import type { ShotRequest } from '../core/actor'
import { groundUnder, isFree } from '../core/collide'
import { PLAYER, SLIME } from '../core/config'
import type { Form, MoveEnv, MoveState } from '../core/movement'
import { eyeHeight, footingAt } from '../core/movement'
import { hasLineOfSight } from '../core/raycast'
import type { Vec3 } from '../core/vec'
import { clamp, distance } from '../core/vec'
import type { WeaponId } from '../core/weapons'
import { SWITCH_TIME, WEAPONS, WEAPON_IDS, spreadBounds } from '../core/weapons'
import type { PlayerReport } from './protocol'

const MAX_SPEED = 11.5
const MAX_RISE = 9.5
const SLACK = 3
const ORIGIN_SLACK = 1.6
/** Сеть склеивает пакеты, поэтому сроки проверяем с запасом в десятую долю секунды. */
const JITTER = 0.1
const MAX_SEQ_JUMP = 8
/** Запас очереди: честные выстрелы иногда приходят пачкой. */
const BURST: readonly number[] = [4, 1.6, 1.6]

const fullAmmo = (): readonly number[] => WEAPON_IDS.map((w) => WEAPONS[w].mag + WEAPONS[w].reserve)
const lift = (p: Vec3, y: number): Vec3 => ({ ...p, y: p.y + y })

/**
 * Проверяет игрока по сети: не быстрее возможного, не сквозь стены, не чаще темпа оружия,
 * не бесконечными патронами и не из слизи.
 */
export class PlayerGuard {
  private last: Vec3
  private lastTime: number
  private reachXZ = SLACK
  private reachY = SLACK
  private tokens: readonly number[] = BURST
  private tokenTime: number
  private ammo = fullAmmo()
  private slimeAt = -Infinity
  private lastShot: { readonly time: number; readonly weapon: WeaponId; readonly seq: number } | null = null

  constructor(pos: Vec3, time: number) {
    this.last = pos
    this.lastTime = time
    this.tokenTime = time
  }

  /** Состояние, которому можно верить, или null, если такое движение невозможно. */
  move(r: PlayerReport, env: MoveEnv, time: number): MoveState | null {
    const dt = clamp(time - this.lastTime, 0, 1)
    this.lastTime = time
    this.reachXZ = Math.min(SLACK + MAX_SPEED * 0.3, this.reachXZ + MAX_SPEED * dt)
    this.reachY = Math.min(SLACK + PLAYER.maxFall * 0.3, this.reachY + MAX_RISE * dt)
    const flat = Math.hypot(r.pos.x - this.last.x, r.pos.z - this.last.z)
    const rise = r.pos.y - this.last.y
    if (flat > this.reachXZ || rise > this.reachY || !this.canStand(r.pos, env)) return null
    if (!hasLineOfSight(env.map.solids, lift(this.last, 0.5), lift(r.pos, 0.5))) return null
    this.reachXZ -= flat
    this.reachY -= Math.max(0, rise)
    this.last = r.pos
    const state = this.stateOf(r, env, time)
    if (state.form === 'slime' && (state.climb >= 0 || state.footing === 'own')) this.refill(dt)
    return state
  }

  private canStand(p: Vec3, env: MoveEnv): boolean {
    const inside = Math.abs(p.x) <= env.map.halfX && Math.abs(p.z) <= env.map.halfZ && p.y >= -0.05 && p.y < 12
    return inside && isFree(env.map, lift(p, 0.1), PLAYER.half - 0.12, 0.4)
  }

  /** Из слизи нельзя выйти мгновенно: до конца выхода игрок остаётся уязвимым и без оружия. */
  private formOf(form: Form, time: number): Form {
    if (form === 'slime') this.slimeAt = time
    return form === 'human' && time - this.slimeAt < SLIME.exitTime - JITTER ? 'exiting' : form
  }

  /** Краску под слизью создатель смотрит у себя: притвориться спрятанным нельзя. */
  private stateOf(r: PlayerReport, env: MoveEnv, time: number): MoveState {
    const ground = r.vel.y > 0.5 ? -1 : groundUnder(env.map, r.pos)
    const climb = r.form === 'slime' && this.onOwnWall(r, env) ? r.climb : -1
    return {
      pos: r.pos,
      vel: r.vel,
      grounded: ground >= 0,
      ground,
      form: this.formOf(r.form, time),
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
    return [0.12, 0.4].some((y) => env.paint.samplePoint(s.id, lift(r.pos, y)) === env.team)
  }

  private refill(dt: number): void {
    const cap = fullAmmo()
    this.ammo = this.ammo.map((n, w) => Math.min(cap[w]!, n + (cap[w]! * dt * 1.2) / SLIME.refillTime))
  }

  /** Выстрел с исправленным разбросом или null, если он невозможен. */
  shot(s: ShotRequest, body: MoveState, env: MoveEnv, time: number): ShotRequest | null {
    const dt = clamp(time - this.tokenTime, 0, 5)
    this.tokenTime = time
    this.tokens = this.tokens.map((n, w) => Math.min(BURST[w]!, n + (dt * 1.08) / WEAPONS[w as WeaponId].interval))
    const honest = this.inOrder(s, time)
    if (this.tokens[s.weapon]! < 1 || this.ammo[s.weapon]! < 1) return null
    // Патрон тратится и на отклонённый выстрел: перебирать варианты невыгодно.
    this.spend(s.weapon)
    const eye = lift(body.pos, eyeHeight('human'))
    if (!honest || distance(s.origin, eye) > ORIGIN_SLACK || !hasLineOfSight(env.map.solids, eye, s.origin)) return null
    const [lo, hi] = spreadBounds(s.weapon)
    return { ...s, spread: clamp(s.spread, lo, hi) }
  }

  private spend(weapon: WeaponId): void {
    const less = (list: readonly number[]) => list.map((n, w) => (w === weapon ? n - 1 : n))
    this.tokens = less(this.tokens)
    this.ammo = less(this.ammo)
  }

  /** Номер выстрела задаёт разброс, поэтому идёт только вперёд. Смена оружия занимает время. */
  private inOrder(s: ShotRequest, time: number): boolean {
    const prev = this.lastShot
    this.lastShot = { time, weapon: s.weapon, seq: s.seq }
    if (!prev) return true
    const ahead = (s.seq - prev.seq) & 0xffff
    return ahead >= 1 && ahead <= MAX_SEQ_JUMP && (s.weapon === prev.weapon || time - prev.time > SWITCH_TIME - JITTER)
  }

  /** Создатель вернул игрока на место. Запас хода не восстанавливаем, иначе так можно телепортироваться. */
  correct(pos: Vec3): void {
    this.last = pos
  }

  /** Новая жизнь: полный запас патронов и хода. */
  respawn(pos: Vec3, time: number): void {
    this.last = pos
    this.lastTime = time
    this.reachXZ = SLACK
    this.reachY = SLACK
    this.slimeAt = -Infinity
    this.ammo = fullAmmo()
  }
}
