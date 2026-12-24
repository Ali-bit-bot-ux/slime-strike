/** Полная скорость, спокойный фон или стоящая картинка. */
export type Pace = 'full' | 'calm' | 'still'

export interface Scene {
  /** На экране матч, а не меню и не итоги. */
  readonly fighting: boolean
  /** Время в матче остановлено паузой. */
  readonly frozen: boolean
  /** Игрок ушёл в другое окно. */
  readonly away: boolean
  /** Сколько мышь и клавиши не трогали. */
  readonly idleMs: number
}

/** Через столько без мыши и клавиш фон меню замирает: о вкладке, скорее всего, забыли. */
export const REST_AFTER = 20_000

/** Промежуток между кадрами. Стоящую картинку всё же обновляем: браузер мог её потерять. */
const GAP: Readonly<Record<Pace, number>> = { full: 0, calm: 1000 / 30, still: 1000 }
/** Кадры приходят чуть неровно, без запаса терялся бы каждый третий. */
const SLACK = 4

export const paceOf = (s: Scene): Pace => {
  if (s.fighting) return s.frozen ? 'still' : 'full'
  return s.away || s.idleMs >= REST_AFTER ? 'still' : 'calm'
}

/** Решает, какие кадры пропустить, чтобы зря не греть компьютер. */
export class Pacer {
  private pace: Pace | null = null
  private last = 0

  due(now: number, pace: Pace): boolean {
    if (pace === this.pace && now - this.last < GAP[pace] - SLACK) return false
    this.pace = pace
    this.last = now
    return true
  }

  /** Следующий кадр нарисовать обязательно: например, изменился размер окна. */
  wake(): void {
    this.pace = null
  }
}

/** Браузер сам шлёт движение, когда под стоящим курсором меняется страница. Это не человек. */
export const isRealTouch = (e: { readonly type: string; readonly movementX?: number; readonly movementY?: number }): boolean =>
  e.type !== 'pointermove' || e.movementX !== 0 || e.movementY !== 0

/** Следит, пользуется ли кто-нибудь страницей. */
export class Presence {
  private touched = performance.now()
  away = false

  constructor() {
    const touch = (e: Event): void => {
      if (!isRealTouch(e)) return
      this.touched = performance.now()
      this.away = false
    }
    for (const type of ['pointermove', 'pointerdown', 'wheel', 'keydown', 'focus'] as const) {
      window.addEventListener(type, touch, { capture: true, passive: true })
    }
    window.addEventListener('blur', () => (this.away = true))
  }

  get idleMs(): number {
    return performance.now() - this.touched
  }
}
