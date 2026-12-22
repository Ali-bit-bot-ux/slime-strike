import type { BufferGeometry } from 'three'
import {
  BackSide,
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  Euler,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector2,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { HEX } from './palette'
import { mergeParts, paintPart, toonModel } from './toon'

const at = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): Matrix4 =>
  new Matrix4().makeRotationFromEuler(new Euler(rx, ry, rz)).setPosition(x, y, z)

/** Уровень столешницы: арена стоит на ней как поднос. */
const TABLE_Y = -1.2

const lathe = (points: readonly (readonly [number, number])[], seg = 28) =>
  new LatheGeometry(points.map(([x, y]) => new Vector2(x, y)), seg)

const jar = (x: number, z: number, jam: string, lid: string, k = 1): BufferGeometry[] => [
  paintPart(lathe([[0, 0], [5 * k, 0], [5.6 * k, 0.8 * k], [5.6 * k, 9 * k], [4.4 * k, 10.6 * k], [0, 10.6 * k]]), jam, at(x, TABLE_Y, z)),
  paintPart(new CylinderGeometry(4.9 * k, 4.9 * k, 2 * k, 28), lid, at(x, TABLE_Y + 11.4 * k, z)),
  paintPart(new CylinderGeometry(5.72 * k, 5.72 * k, 4.4 * k, 28, 1, true), HEX.cream, at(x, TABLE_Y + 4.8 * k, z)),
]

const mug = (x: number, z: number): BufferGeometry[] => [
  paintPart(lathe([[0, 0], [5.4, 0], [6, 0.8], [6.3, 11], [5.6, 11], [5.4, 9.6], [0, 9.6]]), HEX.coral, at(x, TABLE_Y, z)),
  paintPart(new CylinderGeometry(5.5, 5.5, 0.3, 28), HEX.choco, at(x, TABLE_Y + 9.7, z)),
  paintPart(new TorusGeometry(3.1, 0.8, 10, 22), HEX.coral, at(x + 7.2, TABLE_Y + 5.6, z)),
  paintPart(new TorusGeometry(6.2, 0.35, 8, 34), HEX.cream, at(x, TABLE_Y + 8, z, Math.PI / 2)),
]

const donut = (x: number, z: number, glaze: string, y = 0): BufferGeometry[] => {
  const base = TABLE_Y + 1.9 + y
  const sprinkles = Array.from({ length: 16 }, (_, i) => {
    const a = i * 2.4
    const r = 4.1 + Math.sin(i * 5) * 0.8
    const hex = [HEX.cream, HEX.tomato, HEX.wafer][i % 3]!
    return paintPart(new BoxGeometry(0.75, 0.2, 0.2), hex, at(x + Math.cos(a) * r, base + 2.02, z + Math.sin(a) * r, 0, a * 3))
  })
  return [
    paintPart(new TorusGeometry(4.1, 2, 14, 30), HEX.cookie, at(x, base, z, Math.PI / 2)),
    paintPart(new TorusGeometry(4.1, 2.06, 12, 30, Math.PI * 2), glaze, at(x, base + 0.28, z, Math.PI / 2)),
    ...sprinkles,
  ]
}

const cherry = (x: number, z: number, k: number): BufferGeometry[] => [
  paintPart(new SphereGeometry(2.6 * k, 22, 16), HEX.tomato, at(x, TABLE_Y + 2.5 * k, z)),
  paintPart(new CylinderGeometry(0.13 * k, 0.18 * k, 5 * k, 8), HEX.choco, at(x + 0.9 * k, TABLE_Y + 6.8 * k, z, 0, 0, -0.35)),
]

const spoon = (x: number, z: number, turn: number): BufferGeometry[] => {
  const spin = new Matrix4().makeRotationY(turn).setPosition(x, TABLE_Y + 0.5, z)
  const place = (m: Matrix4) => spin.clone().multiply(m)
  return [
    paintPart(new SphereGeometry(3.4, 22, 12), HEX.sugar, place(new Matrix4().makeScale(1, 0.24, 1.4))),
    paintPart(new RoundedBoxGeometry(1.1, 0.5, 19, 2, 0.24), HEX.sugar, place(at(0, 0.2, 13))),
  ]
}

const cookieStack = (x: number, z: number, n: number): BufferGeometry[] =>
  Array.from({ length: n }, (_, i) => {
    const hex = i % 2 ? HEX.cream : HEX.choco
    const r = i % 2 ? 4.4 : 4.9
    return paintPart(new CylinderGeometry(r, r, i % 2 ? 0.8 : 1.3, 26), hex, at(x + Math.sin(i * 2) * 0.4, TABLE_Y + 0.7 + i * 1.05, z))
  })

/** Пакет молока с надписью, нарисованной на холсте. */
const milkCarton = (): Group => {
  const g = new Group()
  const parts = [
    paintPart(new RoundedBoxGeometry(9, 17, 9, 2, 0.3), HEX.sugar, at(0, 8.5, 0)),
    paintPart(new CylinderGeometry(0.4, 6.36, 4.4, 4, 1), HEX.coral, at(0, 19.1, 0, 0, Math.PI / 4)),
    paintPart(new RoundedBoxGeometry(9.1, 3, 9.1, 2, 0.3), HEX.coral, at(0, 1.6, 0)),
  ]
  g.add(toonModel(mergeParts(parts), 0.09, false).group)
  const label = new Mesh(new PlaneGeometry(8.4, 8.4), new MeshBasicMaterial({ map: milkLabel(), transparent: true }))
  label.position.set(0, 9.6, 4.56)
  g.add(label)
  return g
}

const milkLabel = (): CanvasTexture => {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#e8402f'
    ctx.font = '900 54px "Rubik Variable", sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('МОЛОКО', 128, 96)
    ctx.fillStyle = '#5b2c25'
    ctx.font = '700 25px "Rubik Variable", sans-serif'
    ctx.fillText('для серьёзных', 128, 148)
    ctx.fillText('желеек', 128, 180)
  }
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  return tex
}

const table = (): Mesh => {
  const geo = new CylinderGeometry(150, 150, 1, 64)
  const mat = new ShaderMaterial({
    uniforms: {
      uA: { value: new Color(HEX.table) },
      uB: { value: new Color(HEX.tableDark) },
      uFog: { value: new Color(HEX.skyLow) },
    },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 uA; uniform vec3 uB; uniform vec3 uFog; varying vec3 vP;
      void main() {
        float plank = abs(fract(vP.z / 9.0) - 0.5) * 9.0;
        float id = floor(vP.z / 9.0);
        float grain = sin(vP.x * 0.35 + sin(vP.z * 1.7 + id) * 2.2 + id * 9.0);
        vec3 c = mix(uA, uB, smoothstep(0.7, 0.9, grain) * 0.6);
        c = mix(c, uB * 0.6, smoothstep(4.36, 4.42, plank));
        // Тень под подносом арены.
        vec2 q = max(abs(vP.xz) - vec2(23.0, 16.0), 0.0);
        c *= mix(0.55, 1.0, smoothstep(0.0, 6.0, length(q)));
        c = mix(c, uFog, smoothstep(55.0, 140.0, length(vP.xz)));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  })
  const m = new Mesh(geo, mat)
  m.position.y = TABLE_Y - 0.5
  return m
}

/** Кухня вдалеке: тёплый градиент, окно и плитка намёком. */
const sky = (): Mesh => {
  const mat = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: { uLow: { value: new Color(HEX.skyLow) }, uHigh: { value: new Color(HEX.skyHigh) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 uLow; uniform vec3 uHigh; varying vec3 vP;
      void main() {
        vec3 d = normalize(vP);
        float h = clamp(d.y * 1.5, 0.0, 1.0);
        vec3 c = mix(uLow, uHigh, pow(h, 0.75));
        float a = atan(d.x, d.z);
        vec2 t = abs(fract(vec2(a * 9.0, d.y * 11.0)) - 0.5);
        float tile = smoothstep(0.46, 0.485, max(t.x, t.y)) * smoothstep(0.02, 0.1, d.y) * (1.0 - smoothstep(0.35, 0.6, d.y));
        c = mix(c, vec3(1.0), tile * 0.2);
        // Окно, из которого светит солнце.
        vec2 w = vec2(abs(a - 0.62), d.y - 0.48);
        float win = step(w.x, 0.4) * step(abs(w.y), 0.24);
        float bar = step(abs(w.x), 0.014) + step(abs(w.y), 0.014);
        c = mix(c, vec3(1.0, 0.99, 0.93), win * (1.0 - min(bar, 1.0)) * 0.9);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  })
  const m = new Mesh(new SphereGeometry(300, 32, 20), mat)
  // Небо последним: большая его часть уже закрыта.
  m.renderOrder = 1
  return m
}

/** Обочина арены: поднос и гигантская еда вокруг. На игру не влияет. */
export const createScenery = (): Group => {
  const g = new Group()
  const parts = [
    paintPart(new RoundedBoxGeometry(47, 1, 33, 2, 0.4), HEX.coral, at(0, TABLE_Y + 0.62, 0)),
    ...jar(-36, -27, HEX.tomato, HEX.wafer),
    ...jar(-24, -33, '#ff9a3d', HEX.cream, 0.8),
    ...mug(27, -31),
    ...donut(4, -29, HEX.rose),
    ...donut(6, -29.6, HEX.choco, 3.7),
    ...donut(-41, 14, HEX.choco),
    ...cherry(-9, -25, 1),
    ...cherry(-13.5, -27, 0.85),
    ...cherry(38, 22, 1.1),
    ...spoon(17, 25, 1.1),
    ...cookieStack(-19, 27, 8),
    ...cookieStack(39, -4, 11),
  ]
  g.add(sky(), table(), toonModel(mergeParts(parts), 0.07, false).group)
  const milk = milkCarton()
  milk.position.set(-38, TABLE_Y, -6)
  milk.rotation.y = 1.25
  g.add(milk)
  return g
}
