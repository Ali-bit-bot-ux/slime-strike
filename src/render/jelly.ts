import {
  Color,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  RingGeometry,
  SphereGeometry,
  Vector2,
} from 'three'
import type { BufferGeometry, IUniform, Object3D, Vector3 } from 'three'
import type { Team } from '../core/config'
import { clamp } from '../core/vec'
import type { WeaponId } from '../core/weapons'
import { INK, TEAM_DARK, TEAM_HEX, TEAM_LIGHT } from './palette'
import type { WobbleCode } from './toon'
import { TOON_RAMP, outlineMaterial, paintPart, sharedOutline } from './toon'
import type { WeaponModel } from './weaponModels'
import { createWeaponModel } from './weaponModels'

/** Силуэт желейки: широкая юбочка, талия, голова и хвостик-капля сверху. */
const PROFILE: readonly (readonly [number, number])[] = [
  [0, 0], [0.34, 0], [0.45, 0.05], [0.485, 0.16], [0.47, 0.34], [0.42, 0.56], [0.36, 0.78], [0.315, 0.96],
  [0.31, 1.08], [0.335, 1.22], [0.345, 1.36], [0.315, 1.5], [0.235, 1.62], [0.13, 1.7], [0.055, 1.79], [0, 1.86],
]

const WOBBLE_PARS = /* glsl */ `
uniform float uTime;
uniform float uWobble;
`
const WOBBLE_MAIN = /* glsl */ `
{
  float k = smoothstep(0.0, 1.7, position.y);
  float a = uWobble * k;
  transformed.x += sin(uTime * 9.0 + position.y * 4.5) * a * 0.07;
  transformed.z += cos(uTime * 8.0 + position.y * 5.0) * a * 0.05;
  float ang = atan(position.x, position.z);
  float frill = (1.0 - smoothstep(0.0, 0.5, position.y)) * 0.05;
  transformed.xz *= 1.0 + sin(ang * 8.0) * frill + sin(uTime * 5.0 + position.y * 7.0) * uWobble * 0.03;
}
`

const bodyGeometry = (() => {
  let made: BufferGeometry | null = null
  return (): BufferGeometry => {
    if (made) return made
    const lathe = new LatheGeometry(PROFILE.map(([x, y]) => new Vector2(x, y)), 32)
    made = paintPart(lathe, '#ffffff')
    return made
  }
})()

const BALL = new SphereGeometry(1, 20, 14)
const DROP = paintPart(new SphereGeometry(0.36, 22, 14), '#ffffff', new Matrix4().makeScale(1.1, 0.75, 1.25))
const HUMP = new SphereGeometry(0.4, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2)
const WHITE = new MeshToonMaterial({ color: '#ffffff', gradientMap: TOON_RAMP, emissive: '#ffffff', emissiveIntensity: 0.25 })
const BLACK = new MeshBasicMaterial({ color: INK })
const SHINE = new MeshBasicMaterial({ color: '#ffffff' })
const RING = new RingGeometry(0.86, 1, 40)

interface JellyMaterials {
  readonly body: MeshToonMaterial
  readonly outline: ReturnType<typeof outlineMaterial>
  readonly time: IUniform
  readonly wobble: IUniform
}

/** Желейный материал: светлый край, как у просвечивающего мармелада, и волны по телу. */
const jellyMaterials = (team: Team): JellyMaterials => {
  const time: IUniform = { value: 0 }
  const wobble: IUniform = { value: 0 }
  const code: WobbleCode = { pars: WOBBLE_PARS, main: WOBBLE_MAIN, uniforms: { uTime: time, uWobble: wobble } }
  const body = new MeshToonMaterial({ color: TEAM_HEX[team], gradientMap: TOON_RAMP })
  body.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, code.uniforms, {
      uGlow: { value: new Color(TEAM_LIGHT[team]) },
      uDeep: { value: new Color(TEAM_DARK[team]) },
    })
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${WOBBLE_PARS}\nvarying float vH;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${WOBBLE_MAIN}\nvH = position.y;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uGlow;\nuniform vec3 uDeep;\nvarying float vH;')
      .replace('#include <opaque_fragment>', JELLY_FINISH)
  }
  return { body, outline: outlineMaterial(0.02, code), time, wobble }
}

const JELLY_FINISH = /* glsl */ `
{
  vec3 v = normalize(vViewPosition);
  float nv = max(dot(normal, v), 0.0);
  float rim = smoothstep(0.55, 0.15, nv);
  outgoingLight = mix(outgoingLight, uDeep, smoothstep(0.35, 0.0, vH) * 0.35);
  outgoingLight = mix(outgoingLight, uGlow, rim * 0.6);
  vec3 h = normalize(vec3(0.35, 0.75, 0.55) + v);
  outgoingLight += smoothstep(0.93, 0.965, dot(normal, h)) * 0.6;
}
#include <opaque_fragment>
`

const ball = (mat: MeshToonMaterial | MeshBasicMaterial, x: number, y: number, z: number, s: readonly [number, number, number]): Mesh => {
  const m = new Mesh(BALL, mat)
  m.position.set(x, y, z)
  m.scale.set(...s)
  return m
}

/** Что нужно знать о персонаже в кадре. Модель сама ничего не решает. */
export interface JellyPose {
  readonly x: number
  readonly y: number
  readonly z: number
  readonly yaw: number
  readonly pitch: number
  readonly speed: number
  readonly grounded: boolean
  readonly form: 'human' | 'slime' | 'exiting'
  readonly submerged: boolean
  /** Нормаль стены, по которой ползёт слизь. */
  readonly wall: { readonly x: number; readonly z: number } | null
  readonly weapon: WeaponId
  readonly shielded: boolean
  readonly ally: boolean
  /** Команда победила: желейка скачет от радости. */
  readonly cheer: boolean
}

const HANDS_Y = 0.92

export class Jelly {
  readonly root = new Group()
  private readonly upright = new Group()
  private readonly face = new Group()
  private readonly arms = new Group()
  private readonly blob = new Group()
  private readonly ripple = new Group()
  private readonly mats: JellyMaterials
  private readonly mouth: Mesh
  private readonly shield: Mesh
  private readonly rings: readonly Mesh[]
  private readonly guns: readonly WeaponModel[]
  private squash = 0
  private squashVel = 0
  private formK = 1
  private kick = 0
  private ouch = 0
  private wasGrounded = true
  private blinkAt = 2
  private readonly phase = Math.random() * 10

  constructor(team: Team) {
    this.mats = jellyMaterials(team)
    this.upright.add(new Mesh(bodyGeometry(), this.mats.body), new Mesh(bodyGeometry(), this.mats.outline))
    this.upright.children[0]!.castShadow = true
    this.mouth = ball(BLACK, 0, 1.17, -0.315, [0.06, 0.02, 0.03])
    this.buildFace()
    this.guns = ([0, 1, 2] as const).map((w) => createWeaponModel(w, team, 0.012))
    this.buildArms()
    this.shield = this.buildShield(team)
    this.rings = this.buildSlime(team)
    this.upright.add(this.face, this.arms)
    this.root.add(this.upright, this.blob, this.ripple, this.shield)
  }

  private buildFace(): void {
    for (const side of [-1, 1]) {
      const eye = new Group()
      eye.position.set(side * 0.135, 1.37, -0.265)
      eye.add(ball(WHITE, 0, 0, 0, [0.105, 0.13, 0.07]))
      const hull = ball(WHITE, 0, 0, 0.01, [0.122, 0.147, 0.07])
      hull.material = BLACK
      eye.add(hull, ball(BLACK, -side * 0.018, -0.005, -0.055, [0.052, 0.07, 0.03]))
      eye.add(ball(SHINE, -side * 0.018 + 0.022, 0.03, -0.083, [0.017, 0.02, 0.01]))
      this.face.add(eye)
    }
    this.face.add(this.mouth)
  }

  private buildArms(): void {
    const skin = this.mats.body
    for (const [x, z] of [[0.13, -0.2], [-0.02, -0.52]] as const) {
      const hand = ball(skin, x, -0.09, z, [0.085, 0.085, 0.085])
      this.arms.add(hand)
    }
    for (const g of this.guns) {
      g.group.position.set(0.07, 0, -0.42)
      g.group.scale.setScalar(1.35)
      this.arms.add(g.group)
    }
    this.arms.position.set(0.16, HANDS_Y, 0)
  }

  private buildShield(team: Team): Mesh {
    const mat = new MeshBasicMaterial({ color: TEAM_LIGHT[team], transparent: true, opacity: 0.28, depthWrite: false })
    const m = ball(mat, 0, 0.9, 0, [0.78, 1.12, 0.78])
    m.visible = false
    return m
  }

  /** Лужица с глазками для полёта и круги на краске, когда слизь спряталась. */
  private buildSlime(team: Team): readonly Mesh[] {
    const drop = new Mesh(DROP, this.mats.body)
    drop.castShadow = true
    this.blob.add(drop, new Mesh(DROP, sharedOutline(0.018)))
    for (const side of [-1, 1]) {
      this.blob.add(ball(WHITE, side * 0.13, 0.2, -0.24, [0.09, 0.1, 0.07]), ball(BLACK, side * 0.12, 0.2, -0.3, [0.045, 0.055, 0.03]))
    }
    this.blob.position.y = 0.26
    const rings: Mesh[] = []
    for (let i = 0; i < 3; i++) {
      const mat = new MeshBasicMaterial({ color: TEAM_LIGHT[team], transparent: true, depthWrite: false })
      const ring = new Mesh(RING, mat)
      ring.rotation.x = -Math.PI / 2
      ring.renderOrder = 2
      rings.push(ring)
      this.ripple.add(ring)
    }
    const hump = new Mesh(HUMP, this.mats.body)
    hump.scale.set(1, 0.22, 1)
    this.ripple.add(hump)
    return rings
  }

  /** Отдача на модели при выстреле. */
  shoot(): void {
    this.kick = 1
  }

  hurt(): void {
    this.ouch = 1
    this.squashVel += 5
  }

  update(p: JellyPose, dt: number, time: number): void {
    this.root.position.set(p.x, p.y, p.z)
    this.root.rotation.y = p.yaw
    this.formK = clamp(this.formK + (p.form === 'slime' ? -dt * 9 : dt * 4.5), 0, 1)
    this.springs(p, dt)
    const t = time + this.phase
    this.mats.time.value = t
    this.mats.wobble.value = clamp(0.25 + p.speed * 0.1 + Math.abs(this.squash) * 2 + this.ouch, 0, 1.6)
    this.poseUpright(p, t)
    this.poseSlime(p, t)
    this.shield.visible = p.shielded
    this.guns.forEach((g, i) => (g.group.visible = i === p.weapon))
  }

  /** Пружина сжатия: приземлился — сплющился, прыгнул — вытянулся. */
  private springs(p: JellyPose, dt: number): void {
    if (p.grounded && !this.wasGrounded) this.squashVel += 6
    if (!p.grounded && this.wasGrounded) this.squashVel -= 5
    this.wasGrounded = p.grounded
    const h = Math.min(dt, 0.033)
    this.squashVel += (-this.squash * 260 - this.squashVel * 13) * h
    this.squash = clamp(this.squash + this.squashVel * h, -0.4, 0.45)
    this.kick = Math.max(0, this.kick - dt * 7)
    this.ouch = Math.max(0, this.ouch - dt * 3)
  }

  private poseUpright(p: JellyPose, t: number): void {
    this.upright.visible = this.formK > 0.02
    const hop = p.cheer ? Math.abs(Math.sin(t * 6)) : 0
    this.upright.position.y = hop * 0.55
    const bounce = p.grounded ? Math.abs(Math.sin(t * 10)) * Math.min(1, p.speed / 5) * 0.09 : 0
    const grow = this.formK * this.formK * (3 - 2 * this.formK)
    const sy = Math.max(0.05, grow * (1 - this.squash * 0.7 + bounce))
    const sxz = (1.35 - 0.35 * grow) * (1 + this.squash * 0.45 - bounce * 0.4)
    this.upright.scale.set(sxz, sy, sxz)
    this.upright.rotation.z = Math.sin(t * 10) * Math.min(1, p.speed / 5) * 0.05 + (p.cheer ? Math.sin(t * 3) * 0.18 : 0)
    this.arms.rotation.x = p.pitch + this.kick * 0.18
    this.arms.position.z = this.kick * 0.1
    this.face.position.y = p.pitch * 0.09
    this.face.rotation.x = p.pitch * 0.12
    if (t % 4 > this.blinkAt) this.face.scale.y = t % 4 > this.blinkAt + 0.12 ? 1 : 0.72
    const open = Math.max(this.kick, this.ouch)
    this.mouth.scale.set(0.055 + open * 0.02, 0.018 + open * 0.06, 0.03)
  }

  private poseSlime(p: JellyPose, t: number): void {
    const slime = p.form === 'slime'
    this.blob.visible = slime && !p.submerged
    this.blob.rotation.x = Math.sin(t * 12) * 0.12
    this.ripple.visible = slime && p.submerged
    if (!this.ripple.visible) return
    // Свою слизь видно хорошо, чужую — только лёгкой рябью.
    const strength = p.ally ? 0.8 : 0.3
    const moving = clamp(p.speed / 5, 0.25, 1)
    this.rings.forEach((ring, i) => {
      const k = (t * (0.7 + moving) + i / 3) % 1
      ring.scale.setScalar(0.25 + k * 0.85)
      ;(ring.material as MeshBasicMaterial).opacity = (1 - k) * strength * moving
    })
    const hump: Object3D = this.ripple.children[3]!
    hump.visible = p.ally || p.speed > 2
    hump.scale.y = (p.ally ? 0.24 : 0.12) * moving
    if (p.wall) {
      this.ripple.rotation.set(0, Math.atan2(p.wall.x, p.wall.z) - p.yaw, 0)
      this.ripple.rotation.order = 'YXZ'
      this.ripple.rotation.x = Math.PI / 2
      this.ripple.position.set(0, 0.3, 0)
      const back = 0.33
      this.ripple.position.x = -(p.wall.x * Math.cos(p.yaw) - p.wall.z * Math.sin(p.yaw)) * back
      this.ripple.position.z = -(p.wall.x * Math.sin(p.yaw) + p.wall.z * Math.cos(p.yaw)) * back
    } else {
      this.ripple.rotation.set(0, 0, 0)
      this.ripple.position.set(0, 0.025, 0)
    }
  }

  /** Глобальная точка дула: отсюда вылетает след выстрела. */
  muzzle(weapon: WeaponId, target: Vector3): Vector3 {
    const g = this.guns[weapon]!
    return g.group.localToWorld(target.set(0, 0.03, g.muzzleZ))
  }

  dispose(): void {
    this.mats.body.dispose()
    this.mats.outline.dispose()
    for (const m of [this.shield, ...this.rings]) (m.material as MeshBasicMaterial).dispose()
  }
}
