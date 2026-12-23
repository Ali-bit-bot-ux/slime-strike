import type { BufferGeometry } from 'three'
import { BackSide, Color, CylinderGeometry, Group, Mesh, ShaderMaterial, SphereGeometry, TorusGeometry, Vector2 } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { ArenaMap, MapId } from '../core/map'
import { HEX } from './palette'
import {
  TABLE_Y,
  at,
  bottle,
  candle,
  cheeseWheel,
  cherry,
  cookieStack,
  cupcake,
  donut,
  eggs,
  jar,
  macarons,
  milkCarton,
  mug,
  spoon,
  strawberry,
} from './props'
import type { Theme } from './themes'
import { THEMES } from './themes'
import { mergeParts, paintPart, toonModel } from './toon'

/** Поверхность, на которой стоит арена, с мягкой тенью вокруг неё. */
const table = (t: Theme, halfX: number, halfZ: number): Mesh => {
  const geo = new CylinderGeometry(150, 150, 1, 64)
  const mat = new ShaderMaterial({
    uniforms: {
      uA: { value: new Color(t.table) },
      uB: { value: new Color(t.tableDark) },
      uFog: { value: new Color(t.skyLow) },
      uGrain: { value: t.grain },
      uHalf: { value: new Vector2(halfX + 1, halfZ + 1) },
    },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 uA; uniform vec3 uB; uniform vec3 uFog; uniform vec2 uHalf; uniform float uGrain; varying vec3 vP;
      void main() {
        float plank = abs(fract(vP.z / 9.0) - 0.5) * 9.0;
        float id = floor(vP.z / 9.0);
        float grain = sin(vP.x * 0.35 + sin(vP.z * 1.7 + id) * 2.2 + id * 9.0);
        vec3 c = mix(uA, uB, smoothstep(0.7, 0.9, grain) * 0.6 * uGrain);
        c = mix(c, uB * 0.6, smoothstep(4.36, 4.42, plank));
        // Тень под ареной.
        vec2 q = max(abs(vP.xz) - uHalf, 0.0);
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
const sky = (t: Theme): Mesh => {
  const mat = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: { uLow: { value: new Color(t.skyLow) }, uHigh: { value: new Color(t.skyHigh) } },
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

const model = (parts: readonly BufferGeometry[]): Group => toonModel(mergeParts(parts), 0.07, false).group

const kitchen = (): readonly Group[] => {
  const milk = milkCarton()
  milk.position.set(-38, TABLE_Y, -6)
  milk.rotation.y = 1.25
  const food = model([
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
  ])
  return [food, milk]
}

/** Торт стоит на блюде, вокруг сладкий стол. */
const party = (): readonly Group[] => [
  model([
    paintPart(new CylinderGeometry(25, 21, 1, 56), HEX.sugar, at(0, TABLE_Y + 0.62, 0)),
    paintPart(new TorusGeometry(24.6, 0.5, 8, 72), HEX.rose, at(0, TABLE_Y + 1, 0, Math.PI / 2)),
    ...candle(-33, -20, 17, HEX.coral),
    ...candle(-27, -28, 22, HEX.rose),
    ...candle(31, -24, 20, HEX.coral),
    ...candle(36, 15, 15, HEX.rose),
    ...candle(-34, 21, 18, HEX.coral),
    ...cupcake(-9, -32, HEX.rose),
    ...cupcake(3, -35, HEX.cream),
    ...macarons(17, -31, [HEX.rose, '#ffb85c', HEX.coral]),
    ...macarons(-39, 2, [HEX.choco, HEX.rose]),
    ...strawberry(-19, 29, 1.1),
    ...strawberry(-11, 32, 0.9, -0.6),
    ...strawberry(35, -4, 1.2, 0.3),
    ...cherry(39, -12, 1),
    ...spoon(15, 30, 1.25),
  ]),
]

/** Полка холодильника: рядом продукты, лампочка светит сверху. */
const shelf = (): readonly Group[] => {
  const milk = milkCarton()
  milk.position.set(-19, TABLE_Y, -31)
  milk.rotation.y = 0.35
  const food = model([
    paintPart(new RoundedBoxGeometry(51, 1, 23, 2, 0.4), HEX.glassLine, at(0, TABLE_Y + 0.62, 0)),
    ...bottle(-34, -22, HEX.tomato, HEX.cream),
    ...bottle(-4, -33, '#f08a3c', HEX.choco, 0.95),
    ...bottle(38, -14, HEX.choco, HEX.tomato, 0.9),
    ...jar(9, -30, HEX.tomato, HEX.wafer),
    ...jar(22, -32, '#ff9a3d', HEX.coral, 0.85),
    ...cheeseWheel(-38, 6, 0.4),
    ...eggs(4, 28, 5),
    ...cheeseWheel(-22, 28, 2.2),
    ...strawberry(33, 22, 1.1),
    ...strawberry(39, 17, 0.9, -0.4),
    ...cherry(24, 27, 1),
  ])
  return [food, milk]
}

const AROUND: Readonly<Record<MapId, () => readonly Group[]>> = { tray: kitchen, cake: party, fridge: shelf }

/** Обочина арены: стол и гигантская еда вокруг. На игру не влияет. */
export const createScenery = (map: ArenaMap): Group => {
  const theme = THEMES[map.id]
  const g = new Group()
  g.add(sky(theme), table(theme, map.halfX, map.halfZ), ...AROUND[map.id]())
  return g
}
