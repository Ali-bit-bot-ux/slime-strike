import type { ActorView } from '../app/frame'
import { HITBOX, centerOf } from '../core/combat'
import type { Team } from '../core/config'
import type { Solid } from '../core/map'
import { hasLineOfSight } from '../core/raycast'
import type { Vec3 } from '../core/vec'

type Subject = Pick<ActorView, 'id' | 'team' | 'alive' | 'submerged' | 'form' | 'pos'>

/**
 * Видно ли имя. Своих видно всегда, врага — только когда виден он сам:
 * имя сквозь стену или над краской выдавало бы засаду. star — тот, за кем следит камера.
 */
export const canRead = (a: Subject, team: Team, eye: Vec3, solids: readonly Solid[], star = -1): boolean => {
  if (!a.alive) return false
  if (a.team === team || a.id === star) return true
  if (a.submerged) return false
  const head = { ...a.pos, y: a.pos.y + HITBOX.headY }
  const points = a.form === 'human' ? [head, centerOf(a.pos, a.form)] : [centerOf(a.pos, a.form)]
  return points.some((p) => hasLineOfSight(solids, eye, p))
}
