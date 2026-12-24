import type { ActorView } from '../app/frame'
import { centerOf } from '../core/combat'
import type { Solid } from '../core/map'
import { raycast } from '../core/raycast'
import type { Vec3 } from '../core/vec'
import { addScaled, approach, clamp, distance, lerp, lerpAngle, lookDir, normalize, scale, sub, vec } from '../core/vec'

/** Столько смотрим на убийцу с места гибели: видно, откуда прилетело. */
export const LOOK_BACK = 0.8
const TURN = 0.35
const BOOM = 3.6
const BOOM_PITCH = -0.26
/** Ближе к стене камера не подходит: иначе край экрана показал бы её изнанку. */
const SKIN = 0.12
/** Ближе этого желейка закрывает весь экран: ищем другую сторону. */
const ENOUGH = 2
/** Столько места за спиной нужно, чтобы вернуться туда сбоку. */
const ROOMY = 3
/** Теснее этого камера не облетает убийцу, а сразу оказывается с другой стороны. */
const TIGHT = 1.2
/** Раньше этого сторону не меняем: убийца водит прицелом, и камера металась бы за ним. */
const SETTLE = 0.7
/** …а если камеру совсем прижало, ждём меньше. */
const SQUEEZED = 0.2
/** Чаще этого склейку не делаем, даже если убийца крутится волчком. */
const CUT_GAP = 0.5
/** На столько вбок камера ощупывает место заранее, чтобы подъезжать к углам плавно. */
const WHISKERS: readonly number[] = [-0.5, -0.25, 0.25, 0.5]
/** Высота точки, вокруг которой летает камера: голова желейки и макушка слизи. */
const HEAD = 1.45
const PUDDLE = 0.45
const RISE = 5
const SIDES: readonly number[] = [0, 0.7, -0.7, 1.4, -1.4, 2.2, -2.2, Math.PI]

export type Target = Pick<ActorView, 'pos' | 'yaw' | 'form' | 'alive'>

export interface KillShot {
  readonly eye: Vec3
  readonly target: Vec3
  /** Насколько камера уже повернулась от прежнего взгляда игрока, 0..1. */
  readonly turn: number
}

const thicken = (s: Solid): Solid => ({
  ...s,
  min: vec(s.min.x - SKIN, s.min.y - SKIN, s.min.z - SKIN),
  max: vec(s.max.x + SKIN, s.max.y + SKIN, s.max.z + SKIN),
})

/** Стены с запасом: луч до них — это путь камеры, а не точки. */
const cache = new WeakMap<readonly Solid[], readonly Solid[]>()
const thick = (solids: readonly Solid[]): readonly Solid[] => {
  const hit = cache.get(solids)
  if (hit) return hit
  const made = solids.map(thicken)
  cache.set(solids, made)
  return made
}

/** Как далеко от точки можно отъехать в эту сторону. */
const room = (solids: readonly Solid[], from: Vec3, dir: Vec3, want: number): number => raycast(thick(solids), from, dir, want)?.dist ?? want

const back = (angle: number): Vec3 => scale(lookDir(angle, BOOM_PITCH), -1)

/** Камера выбитого игрока: взгляд на убийцу, затем полёт у него за спиной. */
export class KillCam {
  private time = 0
  private side = 0
  private angle = 0
  private dist = 0
  private height = HEAD
  private settled = 0
  private sinceCut = 0
  private chasing = false
  private lost = false
  private shot: Omit<KillShot, 'turn'> | null = null

  update(solids: readonly Solid[], grave: Vec3, killer: Target | undefined, dt: number): KillShot {
    this.time += dt
    // Убийцу тоже выбили или он вышел: остаёмся на месте, иначе камера прыгнула бы к нему на базу.
    if (!killer?.alive) this.lost = true
    if (!this.shot || (!this.lost && this.time < LOOK_BACK)) this.shot = this.fromGrave(solids, grave, killer)
    else if (killer && !this.lost) this.shot = this.chase(solids, killer, dt)
    return { ...this.shot, turn: this.chasing ? 1 : clamp(this.time / TURN, 0, 1) }
  }

  private fromGrave(solids: readonly Solid[], grave: Vec3, killer: Target | undefined): Omit<KillShot, 'turn'> {
    const base = vec(grave.x, grave.y + PUDDLE, grave.z)
    const eye = vec(base.x, base.y + room(solids, base, vec(0, 1, 0), 1.35), base.z)
    const target = killer ? centerOf(killer.pos, killer.form) : addScaled(eye, vec(0, -0.3, -1), 3)
    // Выбили в упор или сверху вниз: точка взгляда не должна совпасть с камерой.
    return { eye, target: distance(eye, target) > 0.3 ? target : addScaled(eye, vec(0, -0.3, -1), 1) }
  }

  private chase(solids: readonly Solid[], killer: Target, dt: number): Omit<KillShot, 'turn'> {
    const pivot = this.pivotOf(solids, killer, dt)
    const free = (side: number): number => room(solids, pivot, back(killer.yaw + side), BOOM)
    this.pickSide(free, dt)
    const want = killer.yaw + this.side
    const angle = this.chasing ? lerpAngle(this.angle, want, 1 - Math.exp(-dt * 6)) : want
    const limit = room(solids, pivot, back(angle), BOOM)
    const goal = free(this.side)
    // Облететь убийцу мешает стена: не протискиваемся вплотную к нему, а сразу встаём куда нужно.
    this.sinceCut += dt
    const cut = !this.chasing || (this.sinceCut > CUT_GAP && limit < TIGHT && limit < goal)
    if (cut) this.sinceCut = 0
    this.angle = cut ? want : angle
    // В стену не заходим никогда, а к углу подъезжаем заранее и плавно.
    const soon = WHISKERS.reduce((m, w) => Math.min(m, Math.max(ENOUGH, room(solids, pivot, back(this.angle + w), BOOM))), limit)
    this.dist = cut ? goal : Math.min(limit, lerp(this.dist, soon, 1 - Math.exp(-dt * (soon < this.dist ? 7 : 3))))
    this.chasing = true
    const near = Math.max(0.4, this.dist)
    const eye = addScaled(pivot, back(this.angle), near)
    // Издалека целимся ниже головы, чтобы желейка была в кадре целиком. Вблизи — выше, иначе имя уйдёт под счёт.
    const drop = clamp(near * 0.5 - 1.27, -0.3, 0.6)
    return { eye, target: addScaled(vec(pivot.x, pivot.y - drop, pivot.z), normalize(sub(pivot, eye)), 0.2) }
  }

  /** Нырок в слизь опускает камеру плавно, но под низким потолком она сразу внизу. */
  private pivotOf(solids: readonly Solid[], killer: Target, dt: number): Vec3 {
    const { x, y, z } = killer.pos
    const want = killer.form === 'human' ? HEAD : PUDDLE
    const roof = PUDDLE + room(solids, vec(x, y + PUDDLE, z), vec(0, 1, 0), HEAD - PUDDLE)
    this.height = Math.min(roof, this.chasing ? approach(this.height, want, dt * RISE) : want)
    return vec(x, y + this.height, z)
  }

  private pickSide(free: (side: number) => number, dt: number): void {
    this.settled += dt
    if (this.chasing && this.settled < (free(this.side) < TIGHT ? SQUEEZED : SETTLE)) return
    const blocked = !this.chasing || free(this.side) < ENOUGH
    const next = blocked ? this.bestSide(free) : free(0) >= ROOMY ? 0 : this.side
    if (next !== this.side) this.settled = 0
    this.side = next
  }

  /** Сторона, где хватает места: ближе к спине, но без перескока через убийцу. */
  private bestSide(free: (side: number) => number): number {
    const effort = (side: number): number => Math.abs(side) * 0.5 + Math.abs(side - this.side)
    const good = SIDES.filter((side) => free(side) >= ENOUGH)
    if (good.length > 0) return good.reduce((a, b) => (effort(b) < effort(a) ? b : a))
    return SIDES.reduce((a, b) => (free(b) > free(a) ? b : a))
  }
}
