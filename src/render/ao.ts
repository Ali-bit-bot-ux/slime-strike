import type { ArenaMap, Solid } from '../core/map'
import { raycast } from '../core/raycast'
import type { Surface, SurfaceSet } from '../core/surfaces'
import { cellPoint } from '../core/surfaces'
import type { Vec3 } from '../core/vec'
import { add, normalize, scale } from '../core/vec'

const STEP = 4
const REACH = 2.6

const hemisphere = (s: Surface): readonly Vec3[] => {
  const out: Vec3[] = [s.n]
  for (const [tilt, count] of [[0.6, 5], [1.25, 7]] as const) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + tilt
      const flat = add(scale(s.u, Math.cos(a)), scale(s.v, Math.sin(a)))
      out.push(normalize(add(scale(s.n, Math.cos(tilt)), scale(flat, Math.sin(tilt)))))
    }
  }
  return out
}

/** Тела, до которых луч вообще может достать: остальные проверять незачем. */
const nearby = (map: ArenaMap, p: Vec3): readonly Solid[] =>
  map.solids.filter(
    (s) =>
      p.x > s.min.x - REACH && p.x < s.max.x + REACH &&
      p.y > s.min.y - REACH && p.y < s.max.y + REACH &&
      p.z > s.min.z - REACH && p.z < s.max.z + REACH,
  )

const openness = (map: ArenaMap, p: Vec3, dirs: readonly Vec3[]): number => {
  const solids = nearby(map, p)
  let sum = 0
  for (const d of dirs) {
    const h = raycast(solids, p, d, REACH)
    sum += h ? h.dist / REACH : 1
  }
  return sum / dirs.length
}

export interface AoMap {
  readonly data: Uint8Array<ArrayBuffer>
  readonly width: number
  readonly height: number
}

/** Запекает мягкие тени в углах один раз при загрузке, в четверть разрешения атласа. */
export const bakeAo = (map: ArenaMap, set: SurfaceSet): AoMap => {
  const width = set.atlasW / STEP
  const height = Math.ceil(set.atlasH / STEP)
  const data = new Uint8Array(width * height).fill(255)
  for (const s of set.list) {
    const dirs = hemisphere(s)
    const x0 = Math.floor(s.ax / STEP)
    const y0 = Math.floor(s.ay / STEP)
    const x1 = Math.min(width - 1, Math.floor((s.ax + s.nu - 1) / STEP))
    const y1 = Math.min(height - 1, Math.floor((s.ay + s.nv - 1) / STEP))
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = Math.min(s.nu - 1, Math.max(0, x * STEP + STEP / 2 - s.ax))
        const j = Math.min(s.nv - 1, Math.max(0, y * STEP + STEP / 2 - s.ay))
        const open = openness(map, add(cellPoint(s, i, j), scale(s.n, 0.04)), dirs)
        data[y * width + x] = Math.round(255 * Math.min(1, open * 1.15) ** 1.2)
      }
    }
  }
  return { data, width, height }
}

