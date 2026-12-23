import type { ActorView, Frame } from '../app/frame'
import type { GameEvent } from '../core/events'
import type { Team } from '../core/config'
import { leaderOf } from '../core/mode'
import type { Vec3 } from '../core/vec'
import { clamp, distance } from '../core/vec'
import type { WeaponId } from '../core/weapons'
import { Music } from './music'
import { sounds } from './sounds'
import type { Spot } from './synth'
import { HERE, Synth } from './synth'

const FINAL_SECONDS = 30
const STEP_LENGTH = 2.3
/** Дробовик оставляет много клякс сразу: столько звуков хватит. */
const SPLATS_PER_FRAME = 3

/** Решает, что и когда звучит. Слушает те же события, что и графика. */
export class SoundDirector {
  private synth: Synth | null = null
  private music: Music | null = null
  private effects = 0.7
  private tune = 0.35
  private weapon: WeaponId = 0
  private lastTick = -1
  private holder: Team | 0 = 0
  private walked = 0
  private bubbleLeft = 0

  constructor() {
    // Браузер разрешает звук только после первого действия игрока.
    const wake = (): void => this.wake()
    for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, wake)
    document.addEventListener('click', (e) => {
      if (this.synth && e.target instanceof HTMLElement && e.target.closest('button')) sounds.click(this.synth)
    })
  }

  private wake(): void {
    if (!this.synth) {
      try {
        this.synth = new Synth()
      } catch {
        return
      }
      this.music = new Music(this.synth)
      this.synth.volumes(this.effects, this.tune)
    }
    if (this.synth.ctx.state === 'suspended') void this.synth.ctx.resume()
  }

  setVolumes(effects: number, music: number): void {
    this.effects = effects
    this.tune = music
    this.synth?.volumes(effects, music)
  }

  /** Фон меню — матч ботов, он идёт без звука. */
  menu(): void {
    this.music?.set('menu')
  }

  update(f: Frame, events: readonly GameEvent[], dt: number): void {
    const s = this.synth
    if (!s || s.ctx.state !== 'running') return
    this.music?.set(f.phase === 'ended' ? 'menu' : f.phase === 'playing' && f.phaseLeft < FINAL_SECONDS ? 'final' : 'match')
    for (const e of events) this.play(s, e, f)
    this.clock(s, f)
    this.throne(s, f)
    this.body(s, f, dt)
  }

  private spot(f: Frame, p: Vec3): Spot {
    const me = f.self.move.pos
    const d = distance(me, p)
    if (d < 0.8) return HERE
    const dx = (p.x - me.x) / d
    const dz = (p.z - me.z) / d
    const right = dx * Math.cos(f.self.yaw) - dz * Math.sin(f.self.yaw)
    return { gain: 1 / (1 + (d / 8) ** 2), pan: clamp(right * 0.8, -1, 1) }
  }

  private at(f: Frame, id: number): Spot | null {
    const a: ActorView | undefined = f.actors.find((x) => x.id === id)
    return a ? this.spot(f, a.pos) : null
  }

  private play(s: Synth, e: GameEvent, f: Frame): void {
    const me = f.self.id
    if (e.k === 'shot') {
      sounds.shot(s, e.weapon, e.id === me ? HERE : this.spot(f, e.origin))
      for (const end of e.ends.slice(0, SPLATS_PER_FRAME)) if (end.kind === 1) sounds.splat(s, this.spot(f, end.point))
    }
    if (e.k === 'hit' && e.by === me) sounds.marker(s, e.head)
    if (e.k === 'hit' && e.to === me) sounds.hurt(s)
    if (e.k === 'kill') {
      sounds.burst(s, this.at(f, e.to) ?? HERE)
      if (e.by === me) sounds.popped(s)
    }
    if (e.k === 'spawn' && e.id === me) sounds.respawn(s)
    if (e.k === 'reload') sounds.reload(s, this.at(f, e.id) ?? HERE)
    if (e.k === 'move') this.move(s, e, f)
    if (e.k === 'phase' && e.phase === 'ended') this.finale(s, f)
  }

  private move(s: Synth, e: Extract<GameEvent, { k: 'move' }>, f: Frame): void {
    const at = this.at(f, e.id)
    if (!at) return
    if (e.what === 'jump') sounds.jump(s, at)
    if (e.what === 'land') sounds.land(s, at)
    if (e.what === 'enter') sounds.dive(s, at)
    if (e.what === 'leave') sounds.surface(s, at)
    if (e.what === 'eject') sounds.ejected(s, at)
  }

  private finale(s: Synth, f: Frame): void {
    const leader = leaderOf(f.score)
    sounds.finale(s, leader === 0 || leader === f.self.team)
  }

  /** Трон сменил хозяина. */
  private throne(s: Synth, f: Frame): void {
    const { holder } = f.score
    if (holder === this.holder) return
    const before = this.holder
    this.holder = holder
    if (f.phase !== 'playing') return
    if (holder !== 0) sounds.throne(s, holder === f.self.team)
    else if (before === f.self.team) sounds.throneLost(s)
  }

  /** Отсчёт перед стартом и последние десять секунд. */
  private clock(s: Synth, f: Frame): void {
    const left = Math.ceil(f.phaseLeft)
    if (left === this.lastTick) return
    this.lastTick = left
    if (f.phase === 'countdown' && left > 0) sounds.tick(s, false)
    if (f.phase === 'playing' && left <= 10 && left > 0) sounds.tick(s, left <= 3)
  }

  private body(s: Synth, f: Frame, dt: number): void {
    const { self } = f
    if (self.weapon.current !== this.weapon) {
      this.weapon = self.weapon.current
      sounds.swap(s)
    }
    if (!self.alive) return
    const speed = Math.hypot(self.move.vel.x, self.move.vel.y, self.move.vel.z)
    if (self.move.form === 'slime') {
      this.bubbleLeft -= dt * (0.4 + speed / 6)
      if (this.bubbleLeft > 0) return
      this.bubbleLeft = 0.09 + Math.random() * 0.12
      sounds.bubble(s, HERE)
      return
    }
    if (!self.move.grounded) return
    this.walked += speed * dt
    if (this.walked < STEP_LENGTH) return
    this.walked = 0
    sounds.step(s, HERE)
  }
}
