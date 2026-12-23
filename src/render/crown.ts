import { CanvasTexture, ConeGeometry, CylinderGeometry, Group, SRGBColorSpace, SphereGeometry, Sprite, SpriteMaterial, Vector3 } from 'three'
import type { PerspectiveCamera } from 'three'
import type { Team } from '../core/config'
import type { ThroneSpot } from '../core/map'
import { HEX, INK, TEAM_DARK, TEAM_HEX, THRONE_FREE } from './palette'
import { at } from './props'
import { mergeParts, paintPart, toonModel } from './toon'

type Holder = Team | 0
const HOLDERS: readonly Holder[] = [0, 1, 2]
const SPIKES = 6
const hexOf = (h: Holder): string => (h === 0 ? THRONE_FREE : TEAM_HEX[h])

const crownModel = (h: Holder): Group => {
  const ring = Array.from({ length: SPIKES }, (_, i) => {
    const a = (i / SPIKES) * Math.PI * 2
    const x = Math.cos(a) * 0.72
    const z = Math.sin(a) * 0.72
    return [
      paintPart(new ConeGeometry(0.34, 0.85, 8), hexOf(h), at(x, 0.62, z)),
      paintPart(new SphereGeometry(0.14, 12, 10), HEX.sugar, at(x, 1.1, z)),
    ]
  }).flat()
  const band = h === 0 ? HEX.tomato : TEAM_DARK[h]
  return toonModel(
    mergeParts([
      paintPart(new CylinderGeometry(0.98, 0.9, 0.5, 24), hexOf(h), at(0, 0.1, 0)),
      paintPart(new CylinderGeometry(1.03, 1.01, 0.16, 24), band, at(0, -0.1, 0)),
      ...ring,
    ]),
    0.03,
  ).group
}

/** Значок короны: виден сквозь стены и не меняется в размере. */
const iconTexture = (h: Holder): CanvasTexture => {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.lineJoin = 'round'
    ctx.lineWidth = 12
    ctx.strokeStyle = INK
    ctx.fillStyle = hexOf(h)
    ctx.beginPath()
    for (const [x, y] of [[20, 100], [14, 42], [42, 64], [64, 24], [86, 64], [114, 42], [108, 100]] as const) ctx.lineTo(x, y)
    ctx.closePath()
    ctx.stroke()
    ctx.fill()
  }
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  return tex
}

const NEAR = 9
const ICON_SIZE = 0.05

/** Корона над троном: цвет показывает, чей он сейчас. */
export class Crown {
  readonly group = new Group()
  private readonly models = HOLDERS.map(crownModel)
  private readonly icons = HOLDERS.map((h) => new SpriteMaterial({ map: iconTexture(h), depthTest: false, depthWrite: false, sizeAttenuation: false, transparent: true, fog: false }))
  private readonly icon = new Sprite(this.icons[0])
  private readonly spot = new Vector3()
  private pop = 0
  private holder: Holder = 0

  constructor() {
    this.group.add(...this.models, this.icon)
    this.icon.renderOrder = 5
    this.group.visible = false
  }

  update(throne: ThroneSpot | null, holder: Holder, camera: PerspectiveCamera, time: number, dt: number): void {
    this.group.visible = throne !== null
    if (!throne) return
    if (holder !== this.holder) this.pop = 1
    this.holder = holder
    this.pop = Math.max(0, this.pop - dt * 2.5)
    this.spot.set(0, throne.crown + Math.sin(time * 1.6) * 0.16, 0)
    this.models.forEach((m, i) => {
      m.visible = i === holder
      m.position.copy(this.spot)
      m.rotation.y = time * 0.9 + this.pop * this.pop * 8
      m.scale.setScalar(1 + Math.sin(this.pop * Math.PI) * 0.6)
    })
    // Рядом корона и так видна, значок только мешал бы целиться.
    const far = camera.position.distanceTo(this.spot)
    this.icon.material = this.icons[holder]!
    this.icon.material.opacity = Math.min(1, Math.max(0, (far - NEAR) / 5)) * 0.92
    this.icon.position.copy(this.spot)
    this.icon.scale.set(ICON_SIZE, ICON_SIZE, 1)
  }
}
