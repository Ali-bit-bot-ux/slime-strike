import type { PerspectiveCamera } from 'three'
import { CanvasTexture, Group, SRGBColorSpace, Sprite, SpriteMaterial } from 'three'
import type { ActorView } from '../app/frame'
import type { Team } from '../core/config'
import type { Solid } from '../core/map'
import { approach } from '../core/vec'
import { INK, TEAM_LIGHT } from './palette'
import { canRead } from './sight'

/** За столько секунд имя проявляется и гаснет: у края укрытия оно не должно мигать. */
const FADE = 0.15
const FAR_SIZE = 0.17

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

/** Имена над всеми игроками. Над врагом — только пока его самого видно. */
export class NameTags {
  readonly group = new Group()
  private readonly tags = new Map<number, Tag>()

  /** star — за кем следит камера выбитого игрока: его имя видно всегда. */
  update(actors: readonly ActorView[], team: Team, camera: PerspectiveCamera, solids: readonly Solid[], dt: number, star = -1): void {
    const here = new Set<number>()
    for (const a of actors) {
      if (a.isSelf) continue
      here.add(a.id)
      const tag = this.tagFor(a)
      const { material } = tag.sprite
      material.opacity = approach(material.opacity, canRead(a, team, camera.position, solids, star) ? 1 : 0, dt / FADE)
      tag.sprite.visible = a.alive && material.opacity > 0
      if (!tag.sprite.visible) continue
      const d = Math.hypot(a.pos.x - camera.position.x, a.pos.z - camera.position.z)
      // Вблизи имя растёт вместе с игроком, а вдали перестаёт уменьшаться: его должно быть можно прочитать.
      const k = Math.max(0.9 + d * 0.055, d * FAR_SIZE)
      tag.sprite.scale.set(k * 1.6, k * 0.3, 1)
      tag.sprite.position.set(a.pos.x, a.pos.y + (a.form === 'slime' ? 0.9 : 2.15) + d * 0.012, a.pos.z)
    }
    for (const [id, t] of this.tags) if (!here.has(id)) t.sprite.visible = false
  }

  private tagFor(a: ActorView): Tag {
    const key = `${a.name}:${a.team}`
    const hit = this.tags.get(a.id)
    if (hit?.key === key) return hit
    if (hit) this.remove(a.id, hit)
    const sprite = new Sprite(new SpriteMaterial({ map: draw(a.name, a.team), transparent: true, opacity: 0, depthTest: false }))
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
