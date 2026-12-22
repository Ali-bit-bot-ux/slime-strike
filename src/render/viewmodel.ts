import { AmbientLight, DirectionalLight, Group, Mesh, MeshToonMaterial, PerspectiveCamera, Scene, SphereGeometry, Vector3 } from 'three'
import type { SelfView } from '../app/frame'
import type { Team } from '../core/config'
import { clamp } from '../core/vec'
import type { WeaponId } from '../core/weapons'
import { SWITCH_TIME, WEAPONS } from '../core/weapons'
import { TEAM_HEX } from './palette'
import { TOON_RAMP, outlineMaterial, paintPart } from './toon'
import type { WeaponModel } from './weaponModels'
import { createWeaponModel } from './weaponModels'

const HAND = paintPart(new SphereGeometry(0.062, 18, 14), '#ffffff')
const HAND_INK = outlineMaterial(0.0035)
const REST = new Vector3(0.235, -0.225, -0.6)

/** Оружие и желейные ручки от первого лица. Рисуется отдельным проходом поверх мира. */
export class ViewModel {
  readonly scene = new Scene()
  readonly camera = new PerspectiveCamera(54, 1, 0.01, 10)
  private readonly rig = new Group()
  private guns: readonly WeaponModel[] = []
  private team: Team | null = null
  private skin: MeshToonMaterial | null = null
  private kick = 0
  private bob = 0
  private swayX = 0
  private swayY = 0
  private lastYaw = 0
  private lastPitch = 0

  constructor() {
    const sun = new DirectionalLight('#fff2dc', 2.4)
    sun.position.set(-0.6, 1.2, 0.8)
    this.scene.add(new AmbientLight('#ffe9e0', 1.5), sun, this.rig)
  }

  setTeam(team: Team): void {
    if (this.team === team) return
    this.team = team
    this.rig.clear()
    const skin = new MeshToonMaterial({ color: TEAM_HEX[team], gradientMap: TOON_RAMP, emissive: TEAM_HEX[team], emissiveIntensity: 0.12 })
    this.skin?.dispose()
    this.skin = skin
    for (const [x, y, z] of [[0.005, -0.115, 0.12], [-0.01, -0.075, -0.2]] as const) {
      for (const mat of [skin, HAND_INK]) {
        const hand = new Mesh(HAND, mat)
        hand.position.set(x, y, z)
        hand.scale.set(1, 0.9, 1.15)
        this.rig.add(hand)
      }
    }
    this.guns = ([0, 1, 2] as const).map((w) => createWeaponModel(w, team, 0.0032))
    for (const g of this.guns) this.rig.add(g.group)
  }

  shoot(weapon: WeaponId): void {
    this.kick = weapon === 0 ? 0.55 : 1.3
  }

  update(s: SelfView, dt: number, time: number): void {
    this.setTeam(s.team)
    this.rig.visible = s.alive && s.move.form === 'human'
    const w = s.weapon
    const speed = Math.hypot(s.move.vel.x, s.move.vel.z)
    this.bob += dt * (s.move.grounded ? speed : 0) * 1.7
    this.kick = Math.max(0, this.kick - dt * (6 + this.kick * 6))
    const ease = 1 - Math.exp(-dt * 12)
    this.swayX += (clamp((s.yaw - this.lastYaw) * 2.4, -0.08, 0.08) - this.swayX) * ease
    this.swayY += (clamp((s.pitch - this.lastPitch) * 2.4, -0.08, 0.08) - this.swayY) * ease
    this.lastYaw = s.yaw
    this.lastPitch = s.pitch
    const walk = Math.min(1, speed / 5.8)
    const spec = WEAPONS[w.current]
    const swap = w.switchLeft / SWITCH_TIME
    const reload = w.reloadLeft > 0 ? Math.sin((1 - w.reloadLeft / spec.reload) * Math.PI) : 0
    this.rig.position.set(
      REST.x + this.swayX + Math.sin(this.bob) * 0.011 * walk,
      REST.y - this.swayY - Math.abs(Math.cos(this.bob)) * 0.012 * walk - swap * 0.35 - reload * 0.11 + clamp(-s.move.vel.y * 0.004, -0.03, 0.03),
      REST.z + this.kick * 0.075,
    )
    this.rig.rotation.set(this.kick * 0.13 - reload * 0.55 + Math.sin(time * 1.6) * 0.006, 0.05 + this.swayX, reload * 0.75 + this.swayX * 1.2)
    this.showGun(w.current, w.mag[w.current] / spec.mag)
  }

  private showGun(current: WeaponId, share: number): void {
    this.guns.forEach((g, i) => {
      g.group.visible = i === current
      const k = Math.max(0.03, Math.min(1, share))
      g.liquid.scale.y = k
    })
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect
    this.camera.updateProjectionMatrix()
  }
}
