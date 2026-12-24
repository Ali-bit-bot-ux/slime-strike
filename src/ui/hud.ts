import type { Death } from '../app/death'
import type { Frame, SelfView } from '../app/frame'
import { PLAYER } from '../core/config'
import type { GameEvent } from '../core/events'
import { MODES } from '../core/mode'
import { wrapAngle } from '../core/vec'
import { WEAPONS, currentSpread } from '../core/weapons'
import { onLanguage, t } from '../i18n'
import { TEAM_HEX, TEAM_LIGHT } from '../render/palette'
import { clock, h, setText, setVar } from './dom'
import { goalText, modeTask, scoreText } from './names'

const FEED_LIFE = 5
const FOV_SCALE = 0.5 / Math.tan((72 * Math.PI) / 360)

interface FeedLine {
  readonly el: HTMLElement
  left: number
}

/** Экран во время боя: счёт, прицел, патроны, лента событий. */
export class Hud {
  private readonly root: HTMLElement
  private readonly lime = h('div', { class: 'tube-fill lime' })
  private readonly berry = h('div', { class: 'tube-fill berry' })
  private readonly limePct = h('span', { class: 'pct lime' })
  private readonly berryPct = h('span', { class: 'pct berry' })
  private readonly timer = h('div', { class: 'timer' })
  private readonly goal = h('div', { class: 'goal' })
  private readonly cross = h('div', { class: 'cross' }, ['t', 'r', 'b', 'l'].map((c) => h('i', { class: c })).concat(h('i', { class: 'dot' })))
  private readonly marker = h('div', { class: 'marker' }, [h('i'), h('i'), h('i'), h('i')])
  private readonly hp = h('b')
  private readonly hpName = h('small')
  private readonly hpBox = h('div', { class: 'hp card' }, [h('span', { class: 'hp-fill' }), this.hpName, this.hp])
  private readonly mag = h('b')
  private readonly reserve = h('span')
  private readonly gunName = h('small')
  private readonly ammo = h('div', { class: 'ammo card' }, [h('div', { class: 'jar' }, [h('i')]), h('div', {}, [this.gunName, h('p', {}, [this.mag, this.reserve])])])
  private readonly slotNames = WEAPONS.map(() => h('span'))
  private readonly slots = this.slotNames.map((name, i) => h('div', { class: 'slot' }, [h('kbd', { text: String(i + 1) }), name]))
  private readonly feed = h('div', { class: 'feed' })
  private readonly big = h('div', { class: 'big' })
  private readonly tip = h('div', { class: 'tip' })
  private readonly foeName = h('b')
  private readonly foeGun = h('span')
  private readonly back = h('p')
  private readonly killerTitle = h('small')
  private readonly killer = h('div', { class: 'killer' }, [this.killerTitle, h('div', {}, [this.foeName, this.foeGun]), this.back])
  private readonly goo = h('div', { class: 'goo' })
  private readonly swim = h('div', { class: 'swim' })
  private readonly arrow = h('div', { class: 'arrow' })
  private lines: FeedLine[] = []
  private markerLeft = 0
  private bigLeft = 0
  private hurtLeft = 0
  private arrowAngle = 0
  private phraseAt = 0

  constructor(root: HTMLElement) {
    this.root = root
    const tube = h('div', { class: 'tube' }, [this.lime, this.berry])
    const top = h('div', { class: 'top' }, [this.limePct, h('div', { class: 'tube-wrap' }, [tube, this.timer, this.goal]), this.berryPct])
    const bottom = h('div', { class: 'bottom' }, [this.hpBox, h('div', { class: 'slots' }, this.slots), this.ammo])
    this.label()
    onLanguage(() => this.label())
    root.append(this.goo, this.swim, this.arrow, top, this.cross, this.marker, this.feed, this.big, this.tip, this.killer, bottom)
  }

  /** Подписи, которые не меняются в бою. */
  private label(): void {
    const { hud, guns } = t()
    setText(this.hpName, hud.health)
    setText(this.killerTitle, hud.killer)
    this.slotNames.forEach((el, i) => setText(el, guns[i] ?? ''))
  }

  show(on: boolean): void {
    this.root.hidden = !on
    if (!on) return
    this.lines = []
    this.feed.replaceChildren()
    this.bigLeft = 0
    this.hurtLeft = 0
    this.markerLeft = 0
  }

  update(f: Frame, events: readonly GameEvent[], dt: number, death: Death | null = null): void {
    for (const e of events) this.onEvent(e, f)
    this.updateScore(f)
    this.updateSelf(f.self)
    this.updateCross(f.self)
    this.updateCenter(f, dt, death)
    this.updateKiller(f, death)
    this.updateFeed(dt)
  }

  private onEvent(e: GameEvent, f: Frame): void {
    const me = f.self.id
    if (e.k === 'hit' && e.by === me) this.hitMarker(e.head, false)
    if (e.k === 'hit' && e.to === me) this.hurt(e.by, f)
    if (e.k === 'kill') this.onKill(e, f)
    if (e.k === 'phase' && e.phase === 'playing') this.shout(t().hud.start, 1.1)
  }

  private hitMarker(head: boolean, kill: boolean): void {
    this.markerLeft = kill ? 0.38 : 0.16
    this.marker.className = `marker on${head ? ' head' : ''}${kill ? ' kill' : ''}`
    this.marker.getAnimations().forEach((a) => a.cancel())
    this.marker.animate([{ transform: 'scale(1.5)' }, { transform: 'scale(1)' }], { duration: 110, easing: 'ease-out' })
  }

  /** Стрелка показывает, с какой стороны прилетело. */
  private hurt(by: number, f: Frame): void {
    this.hurtLeft = 0.8
    const foe = f.actors.find((a) => a.id === by)
    if (!foe) return
    setVar(this.root, '--foe', TEAM_HEX[foe.team])
    const p = f.self.move.pos
    const yaw = Math.atan2(-(foe.pos.x - p.x), -(foe.pos.z - p.z))
    this.arrowAngle = -wrapAngle(yaw - f.self.yaw)
  }

  private onKill(e: Extract<GameEvent, { k: 'kill' }>, f: Frame): void {
    const by = f.actors.find((a) => a.id === e.by)
    const to = f.actors.find((a) => a.id === e.to)
    if (!by || !to) return
    if (e.by === f.self.id) this.hitMarker(e.head, true)
    const { headshot, pops } = t().hud
    const sound = e.head ? headshot : pops[this.phraseAt++ % pops.length]!
    const name = (a: typeof by) => h('b', { text: a.name, attrs: { style: `color:${TEAM_LIGHT[a.team]}` } })
    const mine = e.by === f.self.id || e.to === f.self.id
    const el = h('div', { class: `line${mine ? ' mine' : ''}` }, [name(by), h('i', { text: sound }), name(to)])
    this.feed.append(el)
    this.lines.push({ el, left: FEED_LIFE })
    if (this.lines.length > 5) this.lines.shift()!.el.remove()
  }

  shout(text: string, seconds: number): void {
    setText(this.big, text)
    this.bigLeft = seconds
  }

  private updateScore(f: Frame): void {
    const { score } = f
    // Без цели полоса — весь пол. С целью каждая команда заполняет свою половину.
    const full = score.goal > 0 ? 0.5 / score.goal : 1
    setVar(this.lime, '--k', (score.lime * full).toFixed(4))
    setVar(this.berry, '--k', (score.berry * full).toFixed(4))
    setText(this.limePct, scoreText(score.mode, score.lime))
    setText(this.berryPct, scoreText(score.mode, score.berry))
    setText(this.timer, clock(f.phase === 'countdown' ? MODES[score.mode].duration : f.phaseLeft))
    this.updateGoal(f)
    this.timer.classList.toggle('hot', f.phase === 'playing' && f.phaseLeft <= 20)
    setVar(this.root, '--team', TEAM_HEX[f.self.team])
  }

  /** Чей трон или сколько нужно выбить. Смена хозяина подпрыгивает, чтобы её заметили. */
  private updateGoal(f: Frame): void {
    const text = goalText(f.score, f.self.team)
    setVar(this.goal, '--c', f.score.holder === 0 ? 'var(--milk)' : TEAM_LIGHT[f.score.holder])
    if (this.goal.textContent === text) return
    setText(this.goal, text)
    if (f.phase === 'playing') this.goal.animate([{ scale: '1.35' }, { scale: '1' }], { duration: 260, easing: 'ease-out' })
  }

  private updateSelf(s: SelfView): void {
    const w = s.weapon
    const spec = WEAPONS[w.current]
    setText(this.hp, String(Math.max(0, Math.ceil(s.hp))))
    setVar(this.hpBox, '--k', (Math.max(0, s.hp) / PLAYER.maxHp).toFixed(3))
    this.hpBox.classList.toggle('low', s.alive && s.hp < 35)
    setText(this.gunName, w.reloadLeft > 0 ? t().hud.reloading : (t().guns[w.current] ?? ''))
    setText(this.mag, String(Math.floor(w.mag[w.current])))
    setText(this.reserve, ` / ${Math.floor(w.reserve[w.current])}`)
    const share = w.reloadLeft > 0 ? 1 - w.reloadLeft / spec.reload : w.mag[w.current] / spec.mag
    setVar(this.ammo, '--k', share.toFixed(3))
    this.ammo.classList.toggle('low', w.mag[w.current] < 1)
    this.slots.forEach((el, i) => el.classList.toggle('on', i === w.current))
    this.swim.classList.toggle('on', s.alive && s.move.form === 'slime')
    setVar(this.goo, '--k', s.alive ? Math.min(1, (1 - s.hp / PLAYER.maxHp) * 1.15).toFixed(2) : '0')
  }

  /** Прицел раскрывается ровно на величину разброса. */
  private updateCross(s: SelfView): void {
    const w = s.weapon
    const spread = currentSpread(w, Math.hypot(s.move.vel.x, s.move.vel.z), !s.move.grounded)
    const px = Math.max(w.current === 2 ? 1 : 4, spread * FOV_SCALE * window.innerHeight)
    setVar(this.cross, '--gap', `${Math.min(120, px).toFixed(1)}px`)
    this.cross.hidden = !s.alive || s.move.form !== 'human'
    this.cross.dataset['gun'] = String(w.current)
  }

  private updateCenter(f: Frame, dt: number, death: Death | null): void {
    this.markerLeft -= dt
    if (this.markerLeft <= 0) this.marker.classList.remove('on')
    this.hurtLeft -= dt
    this.arrow.style.opacity = String(Math.max(0, Math.min(1, this.hurtLeft * 2)))
    this.arrow.style.transform = `rotate(${this.arrowAngle}rad)`
    this.bigLeft -= dt
    const s = f.self
    if (f.phase === 'countdown') setText(this.big, String(Math.max(1, Math.ceil(f.phaseLeft))))
    else if (!s.alive && f.phase === 'playing') setText(this.big, death ? '' : this.backText(s))
    else if (this.bigLeft <= 0) setText(this.big, '')
    this.big.classList.toggle('long', (this.big.textContent ?? '').length > 14)
    setText(this.tip, this.tipFor(f))
  }

  private backText(s: SelfView): string {
    return t().hud.respawn(Math.max(1, Math.ceil(s.respawnLeft)))
  }

  /** Подпись под камерой, которая следит за убийцей. */
  private updateKiller(f: Frame, death: Death | null): void {
    const on = death !== null && f.phase === 'playing'
    this.killer.hidden = !on
    if (!on) return
    setText(this.foeName, death.name)
    setVar(this.killer, '--c', TEAM_LIGHT[death.team])
    setText(this.foeGun, t().guns[death.weapon] ?? '')
    setText(this.back, this.backText(f.self))
  }

  private tipFor(f: Frame): string {
    const s = f.self
    if (f.phase === 'countdown') return t().hud.side(t().teams[s.team], modeTask(f.score))
    if (!s.alive || f.phase !== 'playing') return ''
    if (s.move.form === 'slime') return ''
    const w = s.weapon
    if (w.mag[w.current] < 1 && w.reserve[w.current] < 1) return t().hud.empty
    if (s.move.footing === 'enemy') return t().hud.sticky
    if (f.phaseLeft > MODES[f.score.mode].duration - 14) return t().hud.dive
    return ''
  }

  private updateFeed(dt: number): void {
    for (const l of this.lines) {
      l.left -= dt
      l.el.classList.toggle('gone', l.left < 0.4)
      if (l.left <= 0) l.el.remove()
    }
    if (this.lines.some((l) => l.left <= 0)) this.lines = this.lines.filter((l) => l.left > 0)
  }
}
