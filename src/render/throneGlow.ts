import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshBasicMaterial } from 'three'
import type { ArenaMap } from '../core/map'
import type { Edge } from './marker'
import { openBorder } from './marker'

/** Ниже пояса и вполсилы: сквозь свет цвета искажаются, а игрока и слизь должно быть видно ясно. */
const HEIGHT = 0.6
const BOTTOM_ALPHA = 0.55

/** Стенки высотой 1 вдоль отрезков, прозрачные кверху. */
const walls = (edges: readonly Edge[]): BufferGeometry => {
  const corners = edges.flatMap(([x0, z0, x1, z1]) => [[x0, 0, z0], [x1, 0, z1], [x1, 1, z1], [x0, 0, z0], [x1, 1, z1], [x0, 1, z0]] as const)
  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(new Float32Array(corners.flat()), 3))
  geo.setAttribute('color', new BufferAttribute(new Float32Array(corners.flatMap(([, y]) => [1, 1, 1, 1 - y])), 4))
  return geo
}

/** Свет вдоль рамки трона: границу видно издалека и под мостом, где корону не разглядеть. */
export class ThroneGlow {
  private readonly material = new MeshBasicMaterial({ vertexColors: true, transparent: true, side: DoubleSide, depthWrite: false, forceSinglePass: true })
  readonly mesh = new Mesh(new BufferGeometry(), this.material)
  private map: ArenaMap | null = null

  /** pop — всплеск от 1 до 0, когда трон сменил хозяина. */
  update(map: ArenaMap, hex: string, time: number, pop: number): void {
    if (map !== this.map) {
      this.map = map
      this.mesh.geometry.dispose()
      this.mesh.geometry = walls(openBorder(map.throne, map.solids))
    }
    this.material.color.set(hex)
    this.material.opacity = BOTTOM_ALPHA * (0.88 + Math.sin(time * 2.4) * 0.12) + pop * 0.3
    this.mesh.scale.y = HEIGHT * (1 + pop)
  }
}
