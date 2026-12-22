import { clamp } from '../core/vec'

const WINDOW = 1.2
const SLOW = 1 / 52
const MIN_RATIO = 0.6
const MAX_RATIO = 1.5

/** Снижает внутреннее разрешение, если кадр не укладывается в 60 FPS. */
export class ResolutionGovernor {
  private ratio: number
  private elapsed = 0
  private frames = 0
  private readonly apply: (ratio: number) => void

  constructor(apply: (ratio: number) => void) {
    this.apply = apply
    this.ratio = clamp(window.devicePixelRatio || 1, 0.75, MAX_RATIO)
    apply(this.ratio)
  }

  tick(dt: number): void {
    // Вкладку свернули или кадр завис — такие замеры не считаем.
    if (dt > 0.25) {
      this.elapsed = 0
      this.frames = 0
      return
    }
    this.elapsed += dt
    this.frames++
    if (this.elapsed < WINDOW) return
    const mean = this.elapsed / this.frames
    this.elapsed = 0
    this.frames = 0
    if (mean <= SLOW || this.ratio <= MIN_RATIO) return
    this.ratio = Math.max(MIN_RATIO, this.ratio - (mean > 1 / 40 ? 0.25 : 0.12))
    this.apply(this.ratio)
  }
}
