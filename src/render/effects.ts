import {
  CanvasTexture,
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshToonMaterial,
  Quaternion,
  SRGBColorSpace,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  Vector3,
} from 'three'
import type { Team } from '../core/config'
import type { Vec3 } from '../core/vec'
import { onLanguage, t } from '../i18n'
import { INK, TEAM_HEX, TEAM_LIGHT } from './palette'
import { TOON_RAMP } from './toon'

const DROPS = 420
const STREAKS = 72
const WORDS = 6

interface Drop {
  life: number
  max: number
  size: number
  readonly pos: Vector3
  readonly vel: Vector3
}

interface Streak {
  life: number
  max: number
  width: number
  readonly from: Vector3
  readonly to: Vector3
}

interface Word {
  life: number
  readonly sprite: Sprite
}

const UP = new Vector3(0, 1, 0)

const wordTexture = (text: string): CanvasTexture => {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 192
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.font = '900 italic 118px "Rubik Variable", sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    ctx.lineWidth = 30
    ctx.strokeStyle = INK
    ctx.strokeText(text, 256, 100)
    ctx.fillStyle = '#ffffff'
    ctx.fillText(text, 256, 100)
  }
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  return tex
}

/**
 * Брызги, следы выстрелов и комиксовые надписи. Частицы живут в готовых пулах
 * и меняются на месте: так в бою не создаётся мусор и не дёргается кадр.
 */
export class Effects {
  readonly group = new Group()
  private readonly drops: Drop[]
  private readonly dropMesh: InstancedMesh
  private readonly streaks: Streak[]
  private readonly streakMesh: InstancedMesh
  private readonly words: Word[]
  private textures: readonly CanvasTexture[]
  private nextDrop = 0
  private nextStreak = 0
  private nextWord = 0
  private readonly m = new Matrix4()
  private readonly q = new Quaternion()
  private readonly a = new Vector3()
  private readonly b = new Vector3()
  private readonly s = new Vector3()

  constructor() {
    this.drops = Array.from({ length: DROPS }, () => ({ life: 0, max: 1, size: 0, pos: new Vector3(), vel: new Vector3() }))
    this.streaks = Array.from({ length: STREAKS }, () => ({ life: 0, max: 1, width: 0, from: new Vector3(), to: new Vector3() }))
    this.dropMesh = new InstancedMesh(new SphereGeometry(1, 10, 8), new MeshToonMaterial({ gradientMap: TOON_RAMP }), DROPS)
    this.streakMesh = new InstancedMesh(new CylinderGeometry(0.35, 1, 1, 7), new MeshBasicMaterial(), STREAKS)
    for (const mesh of [this.dropMesh, this.streakMesh]) {
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      mesh.frustumCulled = false
      const n = mesh.count
      for (let i = 0; i < n; i++) {
        mesh.setColorAt(i, new Color('#ffffff'))
        mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0))
      }
      this.group.add(mesh)
    }
    this.textures = t().bursts.map(wordTexture)
    onLanguage(() => {
      for (const old of this.textures) old.dispose()
      this.textures = t().bursts.map(wordTexture)
    })
    this.words = Array.from({ length: WORDS }, () => {
      const sprite = new Sprite(new SpriteMaterial({ map: this.textures[0]!, transparent: true, depthTest: false }))
      sprite.visible = false
      sprite.renderOrder = 5
      this.group.add(sprite)
      return { life: 0, sprite }
    })
  }

  private drop(p: Vec3, v: Vector3, size: number, life: number, tint: Color): void {
    const i = this.nextDrop
    this.nextDrop = (i + 1) % DROPS
    const d = this.drops[i]!
    d.pos.set(p.x, p.y, p.z)
    d.vel.copy(v)
    d.size = size
    d.life = d.max = life
    this.dropMesh.setColorAt(i, tint)
    this.dropMesh.instanceColor!.needsUpdate = true
  }

  /** Брызги в полусферу вокруг нормали. */
  splash(p: Vec3, n: Vec3, team: Team, count: number, power = 4, size = 0.055): void {
    const base = new Color(TEAM_HEX[team])
    const light = new Color(TEAM_LIGHT[team])
    for (let i = 0; i < count; i++) {
      this.a.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(1.7)
      this.a.x += n.x
      this.a.y += n.y + 0.35
      this.a.z += n.z
      this.a.multiplyScalar(power * (0.4 + Math.random() * 0.8))
      this.drop(p, this.a, size * (0.5 + Math.random()), 0.35 + Math.random() * 0.35, Math.random() < 0.3 ? light : base)
    }
  }

  tracer(from: Vec3, to: Vec3, team: Team, width: number, life: number): void {
    const i = this.nextStreak
    this.nextStreak = (i + 1) % STREAKS
    const s = this.streaks[i]!
    s.from.set(from.x, from.y, from.z)
    s.to.set(to.x, to.y, to.z)
    s.width = width
    s.life = s.max = life
    this.streakMesh.setColorAt(i, new Color(TEAM_HEX[team]).lerp(new Color('#ffffff'), 0.25))
    this.streakMesh.instanceColor!.needsUpdate = true
  }

  /** Желейка лопнула: фонтан капель и слово из комикса. */
  burst(p: Vec3, paint: Team, victim: Team): void {
    const mid = { x: p.x, y: p.y + 0.8, z: p.z }
    const up = { x: 0, y: 0.6, z: 0 }
    this.splash(mid, up, victim, 26, 6, 0.12)
    this.splash(mid, up, paint, 34, 7.5, 0.1)
    const w = this.words[this.nextWord]!
    this.nextWord = (this.nextWord + 1) % WORDS
    w.life = 1
    w.sprite.material.map = this.textures[Math.floor(Math.random() * this.textures.length)]!
    w.sprite.material.rotation = (Math.random() - 0.5) * 0.35
    w.sprite.position.set(p.x, p.y + 1.5, p.z)
    w.sprite.visible = true
  }

  update(dt: number, eye: Vector3): void {
    this.updateDrops(dt, eye)
    this.updateStreaks(dt)
    for (const w of this.words) {
      if (w.life <= 0) continue
      w.life -= dt * 1.1
      const k = 1 - w.life
      const pop = k < 0.12 ? k / 0.12 : 1
      w.sprite.scale.set(2.5 * pop, 0.94 * pop, 1)
      w.sprite.position.y += dt * 0.8
      w.sprite.material.opacity = Math.min(1, w.life * 3)
      w.sprite.visible = w.life > 0
    }
  }

  private updateDrops(dt: number, eye: Vector3): void {
    this.drops.forEach((d, i) => {
      if (d.max === 0) return
      d.life -= dt
      if (d.life <= 0) {
        d.max = 0
        this.dropMesh.setMatrixAt(i, this.m.makeScale(0, 0, 0))
        return
      }
      d.vel.y -= 16 * dt
      d.pos.addScaledVector(d.vel, dt)
      // Вплотную к камере капли мельче, чтобы не закрывать прицел.
      const near = Math.min(1, d.pos.distanceTo(eye) / 3.5)
      const k = d.size * near * Math.min(1, (d.life / d.max) * 1.8)
      const stretch = 1 + Math.min(1.4, d.vel.length() * 0.09)
      this.q.setFromUnitVectors(UP, this.a.copy(d.vel).normalize())
      this.dropMesh.setMatrixAt(i, this.m.compose(d.pos, this.q, this.s.set(k, k * stretch, k)))
    })
    this.dropMesh.instanceMatrix.needsUpdate = true
  }

  /** Капля-трассер: короткий отрезок, летящий от дула к точке попадания. */
  private updateStreaks(dt: number): void {
    this.streaks.forEach((s, i) => {
      if (s.max === 0) return
      s.life -= dt
      if (s.life <= 0) {
        s.max = 0
        this.streakMesh.setMatrixAt(i, this.m.makeScale(0, 0, 0))
        return
      }
      const k = 1 - s.life / s.max
      this.a.copy(s.from).lerp(s.to, Math.min(1, k * 1.25))
      this.b.copy(s.from).lerp(s.to, Math.max(0, k * 1.25 - 0.4))
      const len = Math.max(0.01, this.a.distanceTo(this.b))
      this.s.copy(this.a).sub(this.b).normalize()
      this.q.setFromUnitVectors(UP, this.s)
      const mid = this.a.add(this.b).multiplyScalar(0.5)
      this.streakMesh.setMatrixAt(i, this.m.compose(mid, this.q, this.s.set(s.width, len, s.width)))
    })
    this.streakMesh.instanceMatrix.needsUpdate = true
  }
}
