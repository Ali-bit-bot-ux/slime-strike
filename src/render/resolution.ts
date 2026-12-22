import { clamp } from '../core/vec'

const WINDOW = 1200
const SLOW = 1000 / 57
const HITCH = 250
const MIN_RATIO = 0.6
const MAX_RATIO = 1.5
/** Столько шагов без толку — значит, дело не в видеокарте. */
const MAX_TRIES = 3
const GAIN = 0.92

/**
 * Снижает внутреннее разрешение, если кадр не укладывается в 60 FPS. Если это не помогает
 * (монитор 50 Гц, экономия батареи), возвращает прежнюю чёткость и больше не вмешивается.
 */
export class ResolutionGovernor {
  private ratio: number
  private last = 0
  private elapsed = 0
  private frames = 0
  private start: { readonly ratio: number; readonly mean: number } | null = null
  private tries = 0
  private done = false
  private readonly apply: (ratio: number) => void

  constructor(apply: (ratio: number) => void) {
    this.apply = apply
    this.ratio = clamp(window.devicePixelRatio || 1, 0.75, MAX_RATIO)
    apply(this.ratio)
  }

  /** Вызывать раз в кадр. Время меряет сам: игровой шаг ограничен и для замера не годится. */
  tick(now = performance.now()): void {
    const dt = now - this.last
    this.last = now
    if (this.done) return
    if (dt > HITCH) return this.restart()
    this.elapsed += dt
    this.frames++
    if (this.elapsed < WINDOW) return
    const mean = this.elapsed / this.frames
    this.restart()
    this.judge(mean)
  }

  private restart(): void {
    this.elapsed = 0
    this.frames = 0
  }

  private judge(mean: number): void {
    if (mean <= SLOW) {
      this.start = null
      this.tries = 0
      return
    }
    if (this.start && mean < this.start.mean * GAIN) this.start = null
    if (!this.start) {
      this.start = { ratio: this.ratio, mean }
      this.tries = 0
    }
    if (this.tries >= MAX_TRIES || this.ratio <= MIN_RATIO) {
      this.done = true
      if (this.tries > 0) this.set(this.start.ratio)
      return
    }
    this.tries++
    this.set(Math.max(MIN_RATIO, this.ratio - (mean > 25 ? 0.2 : 0.1)))
  }

  private set(ratio: number): void {
    this.ratio = ratio
    this.apply(ratio)
  }
}
