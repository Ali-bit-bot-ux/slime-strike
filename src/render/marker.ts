import type { Solid, ThroneSpot } from '../core/map'
import { containsPoint, inThrone } from '../core/map'
import { hasLineOfSight } from '../core/raycast'
import type { Vec3 } from '../core/vec'
import { clamp, vec } from '../core/vec'

/** Где значок ещё читается, в долях половины экрана: выше счёт и таймер, ниже желе и оружие. */
export const SAFE = { x: 0.88, top: 0.56, bottom: -0.4 } as const

export interface Pin {
  readonly x: number
  readonly y: number
  /** Точка вне удобной части экрана, и значок прижат к её краю. */
  readonly moved: boolean
}

/** Место значка на экране. p — точка в осях камеры, вперёд смотрит −z; tan — тангенс половины угла обзора. */
export const pinToScreen = (p: Vec3, tan: number, aspect: number): Pin => {
  // За спиной значок уходит к краю с той стороны, куда ближе поворачиваться. Глубина общая для обоих
  // случаев: иначе при взгляде вниз значок прыгал бы сверху вниз.
  const behind = p.z > -0.01
  const depth = Math.max(Math.abs(p.z), Math.abs(p.x) / (SAFE.x * tan * aspect), 0.01)
  const x = behind ? (p.x < 0 ? -Infinity : Infinity) : p.x / (-p.z * tan * aspect)
  const y = p.y / (depth * tan)
  const cx = clamp(x, -SAFE.x, SAFE.x)
  const cy = clamp(y, SAFE.bottom, SAFE.top)
  return { x: cx, y: cy, moved: cx !== x || cy !== y }
}

/** Нужен ли значок трона: самой короны не видно, а игрок ещё не на троне. */
export const needsSign = (throne: ThroneSpot, eye: Vec3, crown: Vec3, moved: boolean, solids: readonly Solid[]): boolean =>
  !inThrone(throne, eye) && (moved || !hasLineOfSight(solids, eye, crown))

/** Отрезок границы трона: начало и конец на полу. */
export type Edge = readonly [x0: number, z0: number, x1: number, z1: number]
const STEP = 0.5

/** Открытые куски границы. Там, где вплотную стоит стена, свет лёг бы на неё и был бы похож на краску. */
export const openBorder = (t: ThroneSpot, solids: readonly Solid[]): readonly Edge[] => {
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const
  return corners.flatMap(([ax, az], i) => {
    const [bx, bz] = corners[(i + 1) % corners.length]!
    const from = vec(ax * t.halfX, 0, az * t.halfZ)
    const to = vec(bx * t.halfX, 0, bz * t.halfZ)
    const parts = Math.round((Math.abs(to.x - from.x) + Math.abs(to.z - from.z)) / STEP)
    const at = (k: number) => [from.x + ((to.x - from.x) * k) / parts, from.z + ((to.z - from.z) * k) / parts] as const
    // Наружу от стороны, по которой идём.
    const out = ax === bx ? [ax * 0.1, 0] as const : [0, az * 0.1] as const
    return Array.from({ length: parts }, (_, k): Edge => [...at(k), ...at(k + 1)]).filter(([x0, z0, x1, z1]) => {
      const p = vec((x0 + x1) / 2 + out[0], 0.2, (z0 + z1) / 2 + out[1])
      return !solids.some((s) => containsPoint(s, p))
    })
  })
}
