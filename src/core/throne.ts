import type { Team } from './config'
import { TEAMS, enemyOf } from './config'
import type { ArenaMap } from './map'
import { inThrone } from './map'
import type { PaintField } from './paint'

/** Сколько пола трона нужно закрасить, чтобы сесть на него. */
export const TAKE_SHARE = 0.6
/** Ниже этого трон становится ничьим. Зазор нужен, чтобы хозяин не мигал от каждой кляксы. */
export const KEEP_SHARE = 0.5

/** Следит за краской на троне. Сами клетки лежат в общем поле. */
export class ThroneMeter {
  private readonly paint: PaintField
  private readonly cells: Int32Array

  constructor(paint: PaintField, map: ArenaMap) {
    this.paint = paint
    this.cells = paint.countedCells((p) => inThrone(map.throne, p))
  }

  /** Доля пола трона, закрашенная командой. */
  share(team: Team): number {
    let n = 0
    for (let i = 0; i < this.cells.length; i++) if (this.paint.cells[this.cells[i]!] === team) n++
    return n / Math.max(1, this.cells.length)
  }

  /** Кто держит трон сейчас, если до этого его держал prev. */
  holder(prev: Team | 0): Team | 0 {
    if (prev !== 0 && this.share(prev) >= KEEP_SHARE) return prev
    const rivals = prev === 0 ? TEAMS : [enemyOf(prev)]
    return rivals.find((t) => this.share(t) >= TAKE_SHARE) ?? 0
  }
}
