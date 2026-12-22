import type { PerspectiveCamera } from 'three'
import { CanvasTexture, Group, SRGBColorSpace, Sprite, SpriteMaterial } from 'three'
import type { ActorView } from '../app/frame'
import type { Team } from '../core/config'
import { INK, TEAM_LIGHT } from './palette'

interface Tag {
  readonly sprite: Sprite
  readonly key: string
}

const draw = (name: string, team: Team): CanvasTexture => {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 96
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.font = '800 50px "Rubik Variable", sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    ctx.lineWidth = 14
    ctx.strokeStyle = INK
    ctx.strokeText(name, 256, 50)
    ctx.fillStyle = TEAM_LIGHT[team]
    ctx.fillText(name, 256, 50)
  }
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  return tex
}

/** Имена над своими. У врагов подписей нет, чтобы не выдавать засаду. */
export class NameTags {
  readonly group = new Group()
  private readonly tags = new Map<number, Tag>()

  update(actors: readonly ActorView[], team: Team, camera: PerspectiveCamera): void {
    const shown = new Set<number>()
    for (const a of actors) {
      if (a.isSelf || !a.alive || a.team !== team) continue
      shown.add(a.id)
      const tag = this.tagFor(a)
      const d = Math.hypot(a.pos.x - camera.position.x, a.pos.z - camera.position.z)
      const k = 0.9 + d * 0.055
      tag.sprite.visible = true
      tag.sprite.scale.set(k * 1.6, k * 0.3, 1)
      tag.sprite.position.set(a.pos.x, a.pos.y + (a.form === 'slime' ? 0.9 : 2.15) + d * 0.012, a.pos.z)
    }
    for (const [id, t] of this.tags) if (!shown.has(id)) t.sprite.visible = false
  }

  private tagFor(a: ActorView): Tag {
    const key = `${a.name}:${a.team}`
    const hit = this.tags.get(a.id)
    if (hit?.key === key) return hit
    if (hit) this.remove(a.id, hit)
    const sprite = new Sprite(new SpriteMaterial({ map: draw(a.name, a.team), transparent: true, depthTest: false }))
    sprite.renderOrder = 4
    this.group.add(sprite)
    const made = { sprite, key }
    this.tags.set(a.id, made)
    return made
  }

  private remove(id: number, t: Tag): void {
    this.group.remove(t.sprite)
    t.sprite.material.map?.dispose()
    t.sprite.material.dispose()
    this.tags.delete(id)
  }
}
