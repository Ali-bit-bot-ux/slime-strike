import type { Texture } from 'three'
import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshToonMaterial,
  RGBAFormat,
  RGFormat,
  RedFormat,
  RepeatWrapping,
  Vector2,
  Vector3,
} from 'three'
import type { Team } from '../core/config'
import type { ArenaMap, BoxSolid, Look, RampSolid, Solid, ThroneSpot } from '../core/map'
import type { PaintField } from '../core/paint'
import { createRng } from '../core/rng'
import type { SurfaceSet } from '../core/surfaces'
import { surfaceCorners } from '../core/surfaces'
import type { Vec3 } from '../core/vec'
import { cross, dot, length, normalize, sub, vec } from '../core/vec'
import { bakeAo } from './ao'
import {
  ARENA_FRAGMENT_PARS,
  ARENA_GLOSS_FRAGMENT,
  ARENA_MAP_FRAGMENT,
  ARENA_NORMAL_FRAGMENT,
  ARENA_VERTEX_MAIN,
  ARENA_VERTEX_PARS,
} from './arenaShader'
import { HEX, INK, LOOK_HEX, TEAM_HEX, THRONE_FREE } from './palette'
import { TOON_RAMP } from './toon'

/** Порядок тот же, что в шейдере. */
const LOOKS: readonly Look[] = ['cloth', 'wafer', 'choco', 'sugar', 'board', 'cookie', 'cream', 'sponge', 'frost', 'cheese', 'glass']
const BASE = LOOKS.map((l) => LOOK_HEX[l])
const LINE = [HEX.check, HEX.waferLine, HEX.chocoLine, HEX.sugarLine, HEX.boardLine, HEX.chip, HEX.cream2Line, HEX.jam, HEX.frostLine, HEX.cheeseHole, HEX.glassLine]

/** Шум 256×256 в четырёх независимых каналах, повторяется без швов. */
const noiseTexture = (): DataTexture => {
  const rng = createRng(77)
  const data = Uint8Array.from({ length: 256 * 256 * 4 }, () => Math.floor(rng() * 256))
  const tex = new DataTexture(data, 256, 256, RGBAFormat)
  tex.wrapS = RepeatWrapping
  tex.wrapT = RepeatWrapping
  tex.magFilter = LinearFilter
  tex.minFilter = LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.needsUpdate = true
  return tex
}

interface Quad {
  readonly corners: readonly [Vec3, Vec3, Vec3, Vec3]
  readonly n: Vec3
  readonly look: Look
  /** Место в атласе краски или null, если грань не красится. */
  readonly rect: readonly [number, number, number, number] | null
}

class QuadBuffer {
  readonly position: number[] = []
  readonly normal: number[] = []
  readonly paint: number[] = []
  readonly rect: number[] = []
  readonly local: number[] = []
  readonly axisU: number[] = []
  readonly axisV: number[] = []
  readonly look: number[] = []

  add(q: Quad): void {
    const [a, b, , d] = q.corners
    const w = length(sub(b, a))
    const h = length(sub(d, a))
    const u = normalize(sub(b, a))
    const v = normalize(sub(d, a))
    const [x0, y0, x1, y1] = q.rect ?? [0, 0, 0, 0]
    // Порядок обхода зависит от того, правая ли тройка u, v, n.
    const right = dot(cross(u, v), q.n) > 0
    const order = right ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]
    const uv: readonly (readonly [number, number])[] = [[0, 0], [1, 0], [1, 1], [0, 1]]
    for (const i of order) {
      const p = q.corners[i]!
      const [fu, fv] = uv[i]!
      this.position.push(p.x, p.y, p.z)
      this.normal.push(q.n.x, q.n.y, q.n.z)
      this.paint.push(x0 + (x1 - x0) * fu, y0 + (y1 - y0) * fv)
      this.rect.push(x0, y0, x1, y1)
      const r = sub(p, a)
      this.local.push(dot(r, u), dot(r, v), w, h)
      this.axisU.push(u.x, u.y, u.z)
      this.axisV.push(v.x, v.y, v.z)
      this.look.push(LOOKS.indexOf(q.look))
    }
  }

  /** Боковина подъёма — треугольник: четвёртая вершина совпадает с соседней. */
  build(): BufferGeometry {
    const geo = new BufferGeometry()
    const set = (name: string, data: number[], size: number) =>
      geo.setAttribute(name, new BufferAttribute(new Float32Array(data), size))
    set('position', this.position, 3)
    set('normal', this.normal, 3)
    set('aPaint', this.paint, 2)
    set('aRect', this.rect, 4)
    set('aLocal', this.local, 4)
    set('aU', this.axisU, 3)
    set('aV', this.axisV, 3)
    set('aLook', this.look, 1)
    return geo
  }
}

const rampSides = (r: RampSolid): readonly Quad[] => {
  const lowX = r.dir === 'x+' ? r.min.x : r.max.x
  const highX = r.dir === 'x+' ? r.max.x : r.min.x
  return ([[r.max.z, 1], [r.min.z, -1]] as const).map(([z, sign]) => ({
    corners: [vec(highX, r.min.y, z), vec(lowX, r.min.y, z), vec(highX, r.max.y, z), vec(highX, r.max.y, z)] as const,
    n: vec(0, 0, sign),
    look: r.look,
    rect: null,
  }))
}

const bridgeBelow = (s: BoxSolid): readonly Quad[] =>
  s.min.y > 0
    ? [
        {
          corners: [
            vec(s.min.x, s.min.y, s.min.z),
            vec(s.max.x, s.min.y, s.min.z),
            vec(s.max.x, s.min.y, s.max.z),
            vec(s.min.x, s.min.y, s.max.z),
          ],
          n: vec(0, -1, 0),
          look: s.look,
          rect: null,
        },
      ]
    : []

const borderTops = (s: BoxSolid): readonly Quad[] =>
  s.max.y > s.visibleTop
    ? [
        {
          corners: [
            vec(s.min.x, s.visibleTop, s.min.z),
            vec(s.max.x, s.visibleTop, s.min.z),
            vec(s.max.x, s.visibleTop, s.max.z),
            vec(s.min.x, s.visibleTop, s.max.z),
          ],
          n: vec(0, 1, 0),
          look: s.look,
          rect: null,
        },
      ]
    : []

const extraQuads = (s: Solid): readonly Quad[] =>
  s.type === 'ramp' ? rampSides(s) : [...bridgeBelow(s), ...borderTops(s)]

const buildGeometry = (map: ArenaMap, set: SurfaceSet): BufferGeometry => {
  const buf = new QuadBuffer()
  for (const s of set.list) {
    buf.add({ corners: surfaceCorners(s), n: s.n, look: s.look, rect: [s.ax, s.ay, s.ax + s.nu, s.ay + s.nv] })
  }
  for (const s of map.solids) for (const q of extraQuads(s)) buf.add(q)
  return buf.build()
}

/** Сетка арены. Краска хранится в маленькой текстуре, которая собирается из клеток логики. */
export class ArenaMesh {
  readonly mesh: Mesh
  private readonly paintTex: DataTexture
  private readonly pixels: Uint8Array<ArrayBuffer>
  private readonly sunView = { value: new Vector3(0, 1, 0) }
  private readonly throne = { value: new Vector3(0, 0, 0) }
  private readonly throneColor = { value: new Color(THRONE_FREE) }
  private source: PaintField | null = null
  private readonly set: SurfaceSet

  constructor(map: ArenaMap, set: SurfaceSet) {
    this.set = set
    this.pixels = new Uint8Array(set.atlasW * set.atlasH * 2)
    this.paintTex = new DataTexture(this.pixels, set.atlasW, set.atlasH, RGFormat)
    this.paintTex.minFilter = LinearFilter
    this.paintTex.magFilter = LinearFilter
    this.paintTex.needsUpdate = true
    const ao = bakeAo(map, set)
    const aoTex = new DataTexture(ao.data, ao.width, ao.height, RedFormat)
    aoTex.minFilter = LinearFilter
    aoTex.magFilter = LinearFilter
    aoTex.needsUpdate = true
    this.mesh = new Mesh(buildGeometry(map, set), this.material(aoTex))
    this.mesh.castShadow = true
    this.mesh.receiveShadow = true
    this.mesh.frustumCulled = false
    // Арена закрывает почти весь экран: рисуем её первой, чтобы не красить пиксели дважды.
    this.mesh.renderOrder = -2
  }

  private material(ao: Texture): MeshToonMaterial {
    const mat = new MeshToonMaterial({ gradientMap: TOON_RAMP })
    const noise = noiseTexture()
    // Тень отбрасывают только грани спиной к солнцу: освещённые не затеняют сами себя.
    mat.shadowSide = BackSide
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, {
        uPaint: { value: this.paintTex },
        uAO: { value: ao },
        uNoise: { value: noise },
        uAtlas: { value: new Vector2(this.set.atlasW, this.set.atlasH) },
        uTeamA: { value: new Color(TEAM_HEX[1]) },
        uTeamB: { value: new Color(TEAM_HEX[2]) },
        uInk: { value: new Color(INK) },
        uBase: { value: BASE.map((h) => new Color(h)) },
        uLine: { value: LINE.map((h) => new Color(h)) },
        uSunView: this.sunView,
        uThrone: this.throne,
        uThroneColor: this.throneColor,
      })
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${ARENA_VERTEX_PARS}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${ARENA_VERTEX_MAIN}`)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${ARENA_FRAGMENT_PARS}`)
        .replace('#include <map_fragment>', ARENA_MAP_FRAGMENT)
        .replace('#include <normal_fragment_maps>', ARENA_NORMAL_FRAGMENT)
        .replace('#include <opaque_fragment>', ARENA_GLOSS_FRAGMENT)
    }
    return mat
  }

  /** Переносит изменённые строки клеток в текстуру. */
  sync(paint: PaintField): void {
    const fresh = this.source !== paint
    this.source = paint
    const dirty = paint.takeDirty()
    if (!dirty && !fresh) return
    const w = this.set.atlasW
    const from = fresh ? 0 : dirty!.from * w
    const to = fresh ? paint.cells.length : (dirty!.to + 1) * w
    for (let i = from; i < to; i++) {
      const c = paint.cells[i]!
      this.pixels[i * 2] = c === 1 ? 255 : 0
      this.pixels[i * 2 + 1] = c === 2 ? 255 : 0
    }
    this.paintTex.needsUpdate = true
  }

  setSun(viewDir: Vector3): void {
    this.sunView.value.copy(viewDir)
  }

  /** Рамка трона на полу. null — в этом режиме трона нет. */
  setThrone(spot: ThroneSpot | null, holder: Team | 0): void {
    this.throne.value.set(spot?.halfX ?? 0, spot?.halfZ ?? 0, spot ? 1 : 0)
    this.throneColor.value.set(holder === 0 ? THRONE_FREE : TEAM_HEX[holder])
  }
}

