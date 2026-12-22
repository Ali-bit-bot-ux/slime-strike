import type { Synth } from './synth'

/** Настроение: меню спокойнее, бой полный, последние полминуты быстрее. */
export type Mood = 'menu' | 'match' | 'final'

const TEMPO: Readonly<Record<Mood, number>> = { menu: 100, match: 118, final: 140 }
const LOOKAHEAD = 0.18
const POLL = 60

const midi = (n: number): number => 440 * 2 ** ((n - 69) / 12)

/** Четыре такта по шестнадцать долей: бас, мелодия и аккорды. 0 — пауза. */
const ROOTS = [45, 41, 48, 43] as const
const BASS = [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 0] as const
const BASS_STEP = [0, 0, 0, 0, 0, 0, 12, 0, 7, 0, 0, 0, 0, 10, 0, 0] as const
const MELODY: readonly (readonly number[])[] = [
  [69, 0, 0, 72, 0, 0, 76, 0, 0, 74, 0, 72, 0, 0, 0, 0],
  [69, 0, 0, 72, 0, 0, 77, 0, 0, 76, 0, 72, 0, 74, 0, 0],
  [67, 0, 0, 72, 0, 0, 76, 0, 79, 0, 0, 76, 0, 0, 72, 0],
  [71, 0, 74, 0, 0, 79, 0, 0, 77, 0, 74, 0, 71, 0, 0, 0],
]

/** Бодрая мелодия, которую синтезатор играет по нотам на ходу. */
export class Music {
  private step = 0
  private next = 0
  private mood: Mood = 'menu'
  private readonly synth: Synth

  constructor(synth: Synth) {
    this.synth = synth
    window.setInterval(() => this.schedule(), POLL)
  }

  set(mood: Mood): void {
    this.mood = mood
  }

  private schedule(): void {
    const { ctx } = this.synth
    if (ctx.state !== 'running') return
    if (this.next < ctx.currentTime) this.next = ctx.currentTime + 0.05
    while (this.next < ctx.currentTime + LOOKAHEAD) {
      this.playStep(this.next)
      this.next += 60 / TEMPO[this.mood] / 4
      this.step = (this.step + 1) % 128
    }
  }

  private playStep(at: number): void {
    const bar = Math.floor(this.step / 16) % 4
    const s = this.step % 16
    const root = ROOTS[bar]!
    const second = this.step >= 64
    if (BASS[s]) this.note(at, midi(root + BASS_STEP[s]!), 0.2, 0.34, 'triangle')
    const lead = MELODY[bar]![second ? (s + 8) % 16 : s]!
    if (lead) this.note(at, midi(lead), 0.17, this.mood === 'menu' ? 0.11 : 0.14, 'square')
    if (s % 8 === 4) for (const k of [12, 15 + (bar === 0 ? 0 : 1), 19]) this.note(at, midi(root + k), 0.1, 0.06, 'triangle')
    if (this.mood === 'menu') return
    if (s % 8 === 0) this.kick(at)
    if (s % 8 === 4) this.brush(at, 0.2, 1800)
    if (s % 2 === 1 || this.mood === 'final') this.brush(at, 0.055, 7000)
  }

  private note(at: number, freq: number, time: number, gain: number, type: OscillatorType): void {
    const { ctx, music } = this.synth
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    const soft = ctx.createBiquadFilter()
    soft.type = 'lowpass'
    soft.frequency.value = freq * 5
    osc.type = type
    osc.frequency.value = freq
    g.gain.setValueAtTime(gain, at)
    g.gain.exponentialRampToValueAtTime(0.0001, at + time)
    osc.connect(soft).connect(g).connect(music)
    osc.start(at)
    osc.stop(at + time + 0.01)
  }

  private kick(at: number): void {
    const { ctx, music } = this.synth
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.frequency.setValueAtTime(135, at)
    osc.frequency.exponentialRampToValueAtTime(44, at + 0.12)
    g.gain.setValueAtTime(0.5, at)
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.16)
    osc.connect(g).connect(music)
    osc.start(at)
    osc.stop(at + 0.18)
  }

  /** Щётка вместо тарелки: короткий высокий тон с быстрым дрожанием. */
  private brush(at: number, gain: number, freq: number): void {
    const { ctx, music } = this.synth
    const osc = ctx.createOscillator()
    const mod = ctx.createOscillator()
    const depth = ctx.createGain()
    const g = ctx.createGain()
    osc.type = 'square'
    osc.frequency.value = freq
    mod.frequency.value = freq * 1.41
    depth.gain.value = freq * 0.9
    mod.connect(depth).connect(osc.frequency)
    g.gain.setValueAtTime(gain * 0.5, at)
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.05)
    osc.connect(g).connect(music)
    osc.start(at)
    mod.start(at)
    osc.stop(at + 0.06)
    mod.stop(at + 0.06)
  }
}
