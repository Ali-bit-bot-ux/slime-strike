import type { WeaponId } from '../core/weapons'
import type { Spot, Synth } from './synth'

const vary = (v: number, k = 0.12): number => v * (1 + (Math.random() - 0.5) * 2 * k)

/** Набор звуков игры. Каждый собран из двух-трёх слоёв синтезатора. */
export const sounds = {
  shot(s: Synth, w: WeaponId, at: Spot): void {
    if (w === 0) {
      s.sweep({ from: vary(520), to: 130, time: 0.075, gain: 0.5, type: 'triangle' }, at)
      s.hiss({ from: vary(2600), to: 700, time: 0.07, gain: 0.62, q: 0.8 }, at)
    } else if (w === 1) {
      s.sweep({ from: vary(210), to: 42, time: 0.26, gain: 0.75 }, at)
      s.hiss({ from: 1700, to: 180, time: 0.24, gain: 0.8, kind: 'lowpass' }, at)
      s.hiss({ from: 900, to: 2400, time: 0.12, gain: 0.25, q: 4, delay: 0.16 }, at)
    } else {
      s.sweep({ from: vary(1500, 0.05), to: 170, time: 0.2, gain: 0.34, type: 'sawtooth' }, at)
      s.sweep({ from: 300, to: 60, time: 0.16, gain: 0.55 }, at)
      s.hiss({ from: 5200, to: 900, time: 0.3, gain: 0.3, q: 0.7 }, at)
    }
  },

  /** Краска шлёпнулась на поверхность. */
  splat(s: Synth, at: Spot): void {
    s.hiss({ from: vary(900, 0.35), to: 260, time: 0.09, gain: 0.5, q: 2.4 }, at)
    s.sweep({ from: vary(260, 0.3), to: 90, time: 0.07, gain: 0.16 }, at)
  },

  marker(s: Synth, head: boolean): void {
    s.sweep({ from: head ? 2500 : 1650, to: head ? 2100 : 1400, time: 0.05, gain: 0.5, type: 'square' })
    if (head) s.sweep({ from: 3300, to: 3000, time: 0.12, gain: 0.36, delay: 0.045 })
  },

  popped(s: Synth): void {
    ;[660, 880, 1320].forEach((f, i) => s.sweep({ from: f, to: f * 1.01, time: 0.13, gain: 0.26, type: 'triangle', delay: i * 0.065 }))
  },

  /** Желейка лопнула. */
  burst(s: Synth, at: Spot): void {
    s.sweep({ from: 950, to: 65, time: 0.32, gain: 0.6 }, at)
    s.hiss({ from: 2600, to: 220, time: 0.42, gain: 0.6, q: 0.8 }, at)
    ;[0.12, 0.2, 0.31].forEach((delay) => s.sweep({ from: vary(420, 0.4), to: vary(900, 0.3), time: 0.06, gain: 0.2, delay }, at))
  },

  hurt(s: Synth): void {
    s.sweep({ from: vary(330), to: 150, time: 0.13, gain: 0.45, type: 'triangle' })
    s.hiss({ from: 700, to: 300, time: 0.1, gain: 0.35, q: 2 })
  },

  jump(s: Synth, at: Spot): void {
    s.sweep({ from: vary(190), to: 430, time: 0.15, gain: 0.26 }, at)
  },

  land(s: Synth, at: Spot): void {
    s.hiss({ from: 480, to: 170, time: 0.1, gain: 0.32, q: 2 }, at)
  },

  step(s: Synth, at: Spot): void {
    s.hiss({ from: vary(620, 0.3), to: 330, time: 0.06, gain: 0.5, q: 2.5 }, at)
  },

  dive(s: Synth, at: Spot): void {
    s.sweep({ from: 620, to: 120, time: 0.18, gain: 0.4 }, at)
    s.hiss({ from: 1200, to: 300, time: 0.16, gain: 0.25 }, at)
  },

  surface(s: Synth, at: Spot): void {
    s.sweep({ from: 130, to: 640, time: 0.17, gain: 0.36 }, at)
  },

  ejected(s: Synth, at: Spot): void {
    s.sweep({ from: 110, to: 900, time: 0.22, gain: 0.45, type: 'triangle' }, at)
    s.hiss({ from: 400, to: 1800, time: 0.18, gain: 0.35, q: 2 }, at)
  },

  bubble(s: Synth, at: Spot): void {
    s.sweep({ from: vary(330, 0.4), to: vary(720, 0.3), time: 0.055, gain: 0.13 }, at)
  },

  /** Перезарядка: бульканье краски в бак. */
  reload(s: Synth, at: Spot): void {
    s.sweep({ from: 1100, to: 700, time: 0.03, gain: 0.2, type: 'square' }, at)
    ;[0.25, 0.45, 0.65, 0.85].forEach((delay, i) => s.sweep({ from: 230 + i * 45, to: 420 + i * 60, time: 0.1, gain: 0.24, delay }, at))
  },

  swap(s: Synth): void {
    s.sweep({ from: 750, to: 1150, time: 0.045, gain: 0.15, type: 'triangle' })
  },

  respawn(s: Synth): void {
    ;[330, 440, 550].forEach((f, i) => s.sweep({ from: f, to: f * 1.4, time: 0.12, gain: 0.24, delay: i * 0.07 }))
  },

  tick(s: Synth, last: boolean): void {
    s.sweep({ from: last ? 1050 : 700, to: last ? 1000 : 670, time: last ? 0.3 : 0.09, gain: 0.3, type: 'triangle' })
  },

  /** Кто-то сел на трон: свой — фанфара вверх, чужой — вниз. */
  throne(s: Synth, own: boolean): void {
    const tune = own ? [523, 659, 988] : [392, 330, 262]
    tune.forEach((f, i) => s.sweep({ from: f, to: f, time: 0.16, gain: 0.3, type: 'triangle', delay: i * 0.09 }))
  },

  throneLost(s: Synth): void {
    s.sweep({ from: 520, to: 210, time: 0.32, gain: 0.3, type: 'triangle' })
  },

  finale(s: Synth, won: boolean): void {
    const tune = won ? [523, 659, 784, 1047, 784, 1047] : [440, 415, 392, 330]
    const pace = won ? 0.13 : 0.27
    tune.forEach((f, i) => s.sweep({ from: f, to: won ? f : f * 0.94, time: pace * 1.7, gain: 0.34, type: 'triangle', delay: i * pace }))
  },

  click(s: Synth): void {
    s.sweep({ from: 480, to: 880, time: 0.05, gain: 0.16 })
  },
} as const
