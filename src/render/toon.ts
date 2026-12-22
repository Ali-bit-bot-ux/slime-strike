import type { BufferGeometry, IUniform, Matrix4 } from 'three'
import {
  BackSide,
  BufferAttribute,
  Color,
  DataTexture,
  Group,
  Mesh,
  MeshToonMaterial,
  NearestFilter,
  RedFormat,
  ShaderMaterial,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { INK } from './palette'

const makeRamp = (): DataTexture => {
  const tex = new DataTexture(new Uint8Array([0, 0, 180, 255]), 4, 1, RedFormat)
  tex.minFilter = NearestFilter
  tex.magFilter = NearestFilter
  tex.needsUpdate = true
  return tex
}

/** Ступенчатый свет: тень, полутон и свет. Грани спиной к солнцу всегда в тени, поэтому рябь на них невозможна. */
export const TOON_RAMP = makeRamp()

export const toonMaterial = (): MeshToonMaterial => new MeshToonMaterial({ vertexColors: true, gradientMap: TOON_RAMP })

const OUTLINE_VERTEX = /* glsl */ `
attribute vec3 smoothNormal;
uniform float uWidth;
WOBBLE_PARS
void main() {
  vec3 transformed = position;
  vec3 n = smoothNormal;
  WOBBLE_MAIN
  vec4 mv = modelViewMatrix * vec4(transformed, 1.0);
  vec3 vn = normalize(normalMatrix * n);
  // Вдали контур чуть толще, чтобы фигурки читались.
  mv.xyz += vn * uWidth * clamp(-mv.z * 0.11, 0.6, 2.4);
  gl_Position = projectionMatrix * mv;
}`

const OUTLINE_FRAGMENT = /* glsl */ `
uniform vec3 uInk;
void main() {
  gl_FragColor = vec4(uInk, 1.0);
  #include <colorspace_fragment>
}`

export interface WobbleCode {
  readonly pars: string
  readonly main: string
  readonly uniforms: Record<string, IUniform>
}

/** Контур вывернутой оболочкой: рисуем только задние грани, раздутые по нормали. */
export const outlineMaterial = (width: number, wobble?: WobbleCode): ShaderMaterial =>
  new ShaderMaterial({
    side: BackSide,
    uniforms: { uWidth: { value: width }, uInk: { value: new Color(INK) }, ...wobble?.uniforms },
    vertexShader: OUTLINE_VERTEX.replace('WOBBLE_PARS', wobble?.pars ?? '').replace('WOBBLE_MAIN', wobble?.main ?? ''),
    fragmentShader: OUTLINE_FRAGMENT,
  })

/** Усреднённые нормали по совпадающим вершинам, чтобы контур не рвался на углах. */
const addSmoothNormals = (geo: BufferGeometry): void => {
  const pos = geo.getAttribute('position')
  const nor = geo.getAttribute('normal')
  const sums = new Map<string, [number, number, number]>()
  const keyOf = (i: number) => `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`
  for (let i = 0; i < pos.count; i++) {
    const s = sums.get(keyOf(i)) ?? [0, 0, 0]
    sums.set(keyOf(i), [s[0] + nor.getX(i), s[1] + nor.getY(i), s[2] + nor.getZ(i)])
  }
  const out = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = sums.get(keyOf(i))!
    const len = Math.hypot(x, y, z) || 1
    out.set([x / len, y / len, z / len], i * 3)
  }
  geo.setAttribute('smoothNormal', new BufferAttribute(out, 3))
}

/** Готовит деталь: один цвет на вершины, сглаженные нормали, никаких лишних атрибутов. */
export const paintPart = (source: BufferGeometry, hex: string, at?: Matrix4): BufferGeometry => {
  const geo = source.index ? source.toNonIndexed() : source.clone()
  if (at) geo.applyMatrix4(at)
  for (const name of Object.keys(geo.attributes)) {
    if (name !== 'position' && name !== 'normal') geo.deleteAttribute(name)
  }
  const c = new Color(hex)
  const count = geo.getAttribute('position').count
  const colors = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) colors.set([c.r, c.g, c.b], i * 3)
  geo.setAttribute('color', new BufferAttribute(colors, 3))
  addSmoothNormals(geo)
  return geo
}

export const mergeParts = (parts: readonly BufferGeometry[]): BufferGeometry => {
  const merged = mergeGeometries([...parts])
  if (!merged) throw new Error('Не удалось собрать модель из деталей')
  return merged
}

export interface ToonModel {
  readonly group: Group
  readonly body: Mesh
  readonly outline: Mesh
}

const sharedToon = toonMaterial()
const outlineCache = new Map<number, ShaderMaterial>()
export const sharedOutline = (width: number): ShaderMaterial => {
  const hit = outlineCache.get(width)
  if (hit) return hit
  const made = outlineMaterial(width)
  outlineCache.set(width, made)
  return made
}

/** Модель из одной сетки с контуром: два вызова отрисовки на предмет. */
export const toonModel = (geo: BufferGeometry, outline = 0.012, shadow = true): ToonModel => {
  const group = new Group()
  const body = new Mesh(geo, sharedToon)
  const hull = new Mesh(geo, sharedOutline(outline))
  body.castShadow = shadow
  group.add(body, hull)
  return { group, body, outline: hull }
}
