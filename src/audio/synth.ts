/** Куда и как громко звучит: сторона от -1 (слева) до 1 (справа). */
export interface Spot {
  readonly gain: number
  readonly pan: number
}

export const HERE: Spot = { gain: 1, pan: 0 }

interface Sweep {
  readonly from: number
  readonly to: number
  readonly time: number
  readonly gain: number
  readonly type?: OscillatorType
  readonly delay?: number
}

interface Hiss {
  readonly from: number
  readonly to: number
  readonly time: number
  readonly gain: number
  readonly q?: number
  readonly kind?: BiquadFilterType
  readonly delay?: number
}

/** Синтезатор: все звуки игры рождаются из синусов и шума, готовых файлов нет. */
export class Synth {
  readonly ctx: AudioContext
  private readonly effects: GainNode
  readonly music: GainNode
  private readonly noise: AudioBuffer

  constructor() {
    this.ctx = new AudioContext({ latencyHint: 'interactive' })
    const limiter = this.ctx.createDynamicsCompressor()
    limiter.threshold.value = -12
    limiter.ratio.value = 8
    limiter.connect(this.ctx.destination)
    this.effects = this.ctx.createGain()
    this.music = this.ctx.createGain()
    this.effects.connect(limiter)
    this.music.connect(limiter)
    this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate)
    const data = this.noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  }

  volumes(effects: number, music: number): void {
    // Квадрат ближе к тому, как громкость слышит ухо.
    this.effects.gain.setTargetAtTime(effects * effects, this.ctx.currentTime, 0.03)
    this.music.gain.setTargetAtTime(music * music * 1.5, this.ctx.currentTime, 0.03)
  }

  private out(at: Spot, gain: number, start: number, time: number): AudioNode {
    const g = this.ctx.createGain()
    const p = this.ctx.createStereoPanner()
    p.pan.value = at.pan
    g.gain.setValueAtTime(0.0001, start)
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain * at.gain), start + 0.004)
    g.gain.exponentialRampToValueAtTime(0.0001, start + time)
    g.connect(p)
    p.connect(this.effects)
    return g
  }

  /** Тон, скользящий по высоте: «блюп», «боинг», щелчок. */
  sweep(s: Sweep, at: Spot = HERE): void {
    if (at.gain * s.gain < 0.004) return
    const start = this.ctx.currentTime + (s.delay ?? 0)
    const osc = this.ctx.createOscillator()
    osc.type = s.type ?? 'sine'
    osc.frequency.setValueAtTime(s.from, start)
    osc.frequency.exponentialRampToValueAtTime(s.to, start + s.time)
    osc.connect(this.out(at, s.gain, start, s.time))
    osc.start(start)
    osc.stop(start + s.time + 0.02)
  }

  /** Шум через фильтр: брызги, выдох, хлопок. */
  hiss(s: Hiss, at: Spot = HERE): void {
    if (at.gain * s.gain < 0.004) return
    const start = this.ctx.currentTime + (s.delay ?? 0)
    const src = this.ctx.createBufferSource()
    src.buffer = this.noise
    const f = this.ctx.createBiquadFilter()
    f.type = s.kind ?? 'bandpass'
    f.Q.value = s.q ?? 1
    f.frequency.setValueAtTime(s.from, start)
    f.frequency.exponentialRampToValueAtTime(s.to, start + s.time)
    src.connect(f)
    f.connect(this.out(at, s.gain, start, s.time))
    src.start(start, Math.random() * 0.5)
    src.stop(start + s.time + 0.02)
  }
}
