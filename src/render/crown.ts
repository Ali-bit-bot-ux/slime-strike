import { CanvasTexture, ConeGeometry, CylinderGeometry, Group, SRGBColorSpace, SphereGeometry, Sprite, SpriteMaterial, Vector3 } from 'three'
import type { PerspectiveCamera } from 'three'
import type { Frame } from '../app/frame'
import type { Team } from '../core/config'
import type { ArenaMap } from '../core/map'
import { approach } from '../core/vec'
import { needsSign, pinToScreen } from './marker'
import { HEX, INK, TEAM_DARK, TEAM_HEX, TEAM_LIGHT, THRONE_FREE } from './palette'
import { at } from './props'
import { ThroneGlow } from './throneGlow'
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

/** Значок короны: виден сквозь стены и не меняется в размере. Белая кайма отделяет его от тёмного шоколада. */
const iconTexture = (h: Holder): CanvasTexture => {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.lineJoin = 'round'
    ctx.fillStyle = hexOf(h)
    ctx.beginPath()
    for (const [x, y] of [[26, 98], [20, 44], [44, 64], [64, 28], [84, 64], [108, 44], [102, 98]] as const) ctx.lineTo(x, y)
    ctx.closePath()
    for (const [width, line] of [[26, HEX.sugar], [13, INK]] as const) {
      ctx.lineWidth = width
      ctx.strokeStyle = line
      ctx.stroke()
    }
    ctx.fill()
  }
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  return tex
}

const ICON_SIZE = 0.085
/** Значок рисуется на таком расстоянии от камеры: место на экране от него не зависит. */
const ICON_DEPTH = 2
/** За столько секунд значок проявляется и гаснет: у края укрытия он не должен мигать. */
const FADE = 0.15

/** Трон: корона над ним, светящаяся граница и значок, пока короны не видно. Цвет показывает, чей он. */
export class Crown {
  readonly group = new Group()
  private readonly models = HOLDERS.map(crownModel)
  private readonly icons = HOLDERS.map((h) => new SpriteMaterial({ map: iconTexture(h), depthTest: false, depthWrite: false, sizeAttenuation: false, transparent: true, fog: false }))
  private readonly icon = new Sprite(this.icons[0])
  private readonly glow = new ThroneGlow()
  private readonly spot = new Vector3()
  private readonly tmp = new Vector3()
  private pop = 0
  private shown = 0
  private holder: Holder = 0

  constructor() {
    this.group.add(...this.models, this.glow.mesh, this.icon)
    this.icon.renderOrder = 5
    this.icon.scale.set(ICON_SIZE, ICON_SIZE, 1)
    this.group.visible = false
  }

  /** play — смотрим глазами игрока, а не облётом из меню. */
  update(frame: Frame, play: boolean, camera: PerspectiveCamera, time: number, dt: number): void {
    const { map, score: { mode, holder } } = frame
    this.group.visible = mode === 'throne'
    if (!this.group.visible) return
    // На отсчёте трон ничей с самого начала: прошлый матч не в счёт.
    if (frame.phase === 'countdown') this.pop = 0
    else this.pop = holder === this.holder ? Math.max(0, this.pop - dt * 2.5) : 1
    this.holder = holder
    this.spot.set(0, map.throne.crown + Math.sin(time * 1.6) * 0.16, 0)
    this.models.forEach((m, i) => {
      m.visible = i === holder
      m.position.copy(this.spot)
      m.rotation.y = time * 0.9 + this.pop * this.pop * 8
      m.scale.setScalar(1 + Math.sin(this.pop * Math.PI) * 0.6)
    })
    // Свет светлее краски: их нельзя путать.
    this.glow.update(map, holder === 0 ? THRONE_FREE : TEAM_LIGHT[holder], time, this.pop)
    // Выбитому значок ни к чему: он закрыл бы имя того, кто выбил.
    this.placeIcon(map, play && frame.self.alive, camera, dt)
  }

  private placeIcon(map: ArenaMap, wanted: boolean, camera: PerspectiveCamera, dt: number): void {
    const tan = Math.tan((camera.fov / 2) * (Math.PI / 180))
    const pin = pinToScreen(this.tmp.copy(this.spot).applyMatrix4(camera.matrixWorldInverse), tan, camera.aspect)
    const on = wanted && needsSign(map.throne, camera.position, this.spot, pin.moved, map.solids)
    this.shown = approach(this.shown, on ? 1 : 0, dt / FADE)
    this.icon.visible = this.shown > 0
    this.icon.material = this.icons[this.holder]!
    this.icon.material.opacity = this.shown
    this.icon.position.set(pin.x * tan * camera.aspect, pin.y * tan, -1).multiplyScalar(ICON_DEPTH).applyMatrix4(camera.matrixWorld)
  }
}
