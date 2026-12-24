import type { Team } from '../core/config'
import type { GameEvent } from '../core/events'
import type { WeaponId } from '../core/weapons'
import type { Frame } from './frame'

/** Кто и чем выбил своего игрока. Имя храним: убийца может выйти из комнаты. */
export interface Death {
  readonly id: number
  readonly name: string
  readonly team: Team
  readonly weapon: WeaponId
}

/** Помнит убийцу, пока свой игрок не вернулся в бой. */
export const trackDeath = (before: Death | null, f: Frame, events: readonly GameEvent[]): Death | null => {
  if (f.self.alive) return null
  const mine = events.flatMap((e) => (e.k === 'kill' && e.to === f.self.id ? [e] : []))
  const last = mine[mine.length - 1]
  if (!last) return before
  const by = f.actors.find((a) => a.id === last.by && !a.isSelf)
  return by ? { id: by.id, name: by.name, team: by.team, weapon: last.weapon } : null
}
