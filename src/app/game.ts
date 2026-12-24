import { SoundDirector } from '../audio/director'
import type { PlayerInput } from '../core/actor'
import { BERRY, LIME, PAINT } from '../core/config'
import type { GameEvent } from '../core/events'
import { leaderOf } from '../core/mode'
import type { Lang } from '../i18n'
import { setLanguage, t } from '../i18n'
import { cleanName } from '../net/names'
import { GameView } from '../render/gameView'
import { Hud } from '../ui/hud'
import { helpScreen, mainMenu, pauseScreen, readyScreen, resultScreen, settingsScreen, soloScreen } from '../ui/screens'
import type { Settings } from '../ui/settings'
import { loadSettings, parseSettings, saveSettings, withLanguage } from '../ui/settings'
import type { Death } from './death'
import { trackDeath } from './death'
import type { Frame } from './frame'
import { HOST_ID, HostSession } from './hostSession'
import { InputManager } from './input'
import { Pacer, Presence, paceOf } from './pace'
import type { Stage } from './roomFlow'
import { RoomFlow, devDuration, invitedCode } from './roomFlow'
import type { Session } from './session'
import { startTicker } from './ticker'

type Mode = 'menu' | 'match' | 'results'

const MAX_FRAME = 0.1
const LOCK_WAIT = 500
const RELOCK_DELAY = 1300
const RESULT_DELAY = 1400
const DEMO_DELAY = 40
/** Столько кнопки итогов не нажимаются. */
const CALM_DELAY = 900
/** Кадра нет дольше этого — вкладка свёрнута, мир ведёт фоновый таймер. */
const FRAME_GAP = 80

const randomSeed = (): number => Math.floor(Math.random() * 1e6) + 1

/** Главный цикл и переходы между экранами. */
export class Game implements Stage {
  settings: Settings = loadSettings()
  private mode: Mode = 'menu'
  private session: Session
  private paused = false
  private last = performance.now()
  private lastDraw = performance.now()
  private relock = 0
  private demoTimer = 0
  private ticking = false
  private frameNow: Frame
  private death: Death | null = null
  private readonly view: GameView
  private readonly hud: Hud
  private readonly sound = new SoundDirector()
  private readonly input: InputManager
  private readonly pacer = new Pacer()
  private readonly presence = new Presence()
  private readonly rooms: RoomFlow
  private readonly ui: HTMLElement

  constructor(canvas: HTMLCanvasElement, hudRoot: HTMLElement, ui: HTMLElement) {
    this.ui = ui
    this.view = new GameView(canvas)
    this.hud = new Hud(hudRoot)
    this.rooms = new RoomFlow(this)
    this.input = new InputManager(canvas, (locked) => this.onLock(locked))
    this.input.sensitivity = this.settings.sensitivity
    this.sound.setVolumes(this.settings.sound, this.settings.music)
    this.session = this.demo()
    this.frameNow = this.session.frame()
    canvas.addEventListener('click', () => {
      if (this.mode === 'match' && !this.paused) void this.input.lock()
    })
  }

  start(): void {
    this.view.warmUp(this.frameNow.map)
    const code = invitedCode()
    if (code) this.rooms.askCode(code)
    else this.showMenu()
    requestAnimationFrame(this.loop)
    window.addEventListener('resize', () => this.pacer.wake())
    // Ссылку-приглашение вставили в уже открытую вкладку: страница при этом не перезагружается.
    window.addEventListener('hashchange', () => {
      const invite = invitedCode()
      if (invite && !this.inMatch && !this.rooms.active) this.rooms.askCode(invite)
    })
  }

  get inMatch(): boolean {
    return this.mode !== 'menu'
  }

  /** Фон меню — настоящий матч ботов. */
  private demo(): HostSession {
    const { map, mode } = this.settings
    return new HostSession({ map, mode, teamSize: 3, difficulty: 'normal', seed: randomSeed() }, null)
  }

  // ---------- Цикл ----------

  private readonly loop = (now: number): void => {
    requestAnimationFrame(this.loop)
    this.keepTicking()
    const { away, idleMs } = this.presence
    // Ушёл из одиночного матча, не нажав «В бой»: это та же пауза.
    const frozen = this.frozen || (away && !this.online)
    const pace = paceOf({ fighting: this.mode === 'match', frozen, away, idleMs })
    // Бой за спиной меню и забытые итоги никому не нужны, а матч с друзьями ждать не может.
    const hold = pace === 'still' && !this.online
    const due = this.pacer.due(now, pace)
    // Стоящее время не копится, иначе после паузы боты прыгнули бы вперёд.
    if (!due && hold) this.last = now
    if (!due) return
    this.lastDraw = performance.now()
    const step = this.advance(now, hold)
    const { events } = step
    const dt = hold ? 0 : step.dt
    // На экране итогов камера облетает закрашенную арену.
    this.view.render(this.frameNow, events, dt, this.mode === 'match' ? 'play' : 'orbit', this.death)
    if (this.mode === 'match') this.hud.update(this.frameNow, events, dt, this.death)
    // На паузе время стоит, поэтому шаги и бульканье молчат.
    if (this.inMatch) this.sound.update(this.frameNow, events, this.frozen ? 0 : dt)
    else this.sound.menu()
  }

  /** Вкладка свёрнута: матч по сети продолжаем считать, но не рисуем. */
  private readonly backgroundTick = (): void => {
    const now = performance.now()
    if (now - this.lastDraw > FRAME_GAP && this.online) this.advance(now)
  }

  /** Фоновые такты нужны только комнатам, до первой комнаты их нет. */
  private keepTicking(): void {
    if (this.ticking || !this.rooms.active) return
    this.ticking = true
    startTicker(this.backgroundTick)
  }

  /** Идёт матч с живыми людьми: останавливать его нельзя. */
  private get online(): boolean {
    return this.inMatch && this.rooms.active
  }

  private get frozen(): boolean {
    return this.paused && !this.rooms.active
  }

  private advance(now: number, hold = false): { readonly events: readonly GameEvent[]; readonly dt: number } {
    const dt = Math.min(MAX_FRAME, Math.max(0, (now - this.last) / 1000))
    this.last = now
    if (!this.frozen && !hold) this.session.update(dt, this.controls())
    const events = this.session.drain()
    this.frameNow = this.session.frame()
    this.death = trackDeath(this.death, this.frameNow, events)
    this.react(events)
    return { events, dt }
  }

  /** На паузе в сетевом матче желейка просто стоит. */
  private controls(): PlayerInput {
    const inp = this.input.read()
    if (this.mode === 'match' && !this.paused) return inp
    return { ...inp, forward: 0, strafe: 0, jump: false, slime: false, fire: false, reload: false }
  }

  private react(events: readonly GameEvent[]): void {
    for (const e of events) {
      if (e.k === 'spawn' && e.id === this.session.selfId) this.faceCenter()
      if (e.k === 'phase' && e.phase === 'ended') this.onEnd()
    }
  }

  /** После появления игрок смотрит на арену, а не в стену. */
  private faceCenter(): void {
    this.input.look(this.frameNow.self.team === LIME ? -Math.PI / 2 : Math.PI / 2, 0)
  }

  private onEnd(): void {
    if (this.mode === 'menu') return this.swapSession(this.demo())
    this.hud.shout(t().hud.stop, 2)
    const ended = this.session
    window.setTimeout(() => this.mode === 'match' && this.session === ended && this.showResults(), RESULT_DELAY)
  }

  private swapSession(next: Session): void {
    if (this.session !== next) this.session.dispose()
    this.session = next
    this.frameNow = next.frame()
    this.death = null
  }

  // ---------- Экраны ----------

  show(screen: HTMLElement | null, focus = true): void {
    const old = this.ui.firstElementChild
    if (screen && old instanceof HTMLElement && screen.dataset['screen'] && old.dataset['screen'] === screen.dataset['screen']) {
      return this.redraw(old, screen)
    }
    this.ui.replaceChildren(...(screen ? [screen] : []))
    if (focus) screen?.querySelector<HTMLElement>('.btn.main')?.focus({ preventScroll: true })
  }

  /** Тот же экран с новыми данными: фокус и прокрутка остаются на месте. */
  private redraw(old: HTMLElement, next: HTMLElement): void {
    const controls = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('button, input')]
    const at = controls(old).findIndex((el) => el === document.activeElement)
    const top = old.scrollTop
    this.ui.replaceChildren(next)
    next.scrollTop = top
    if (at >= 0) controls(next)[at]?.focus({ preventScroll: true })
  }

  readonly change = (patch: Partial<Settings>): void => {
    const name = patch.name === undefined ? this.settings.name : cleanName(patch.name) || this.settings.name
    const before = this.settings
    this.settings = parseSettings({ ...before, ...patch, name })
    // Выбранные карта и режим сразу видны за меню.
    const other = before.map !== this.settings.map || before.mode !== this.settings.mode
    if (other && this.mode === 'menu') this.refreshDemo()
    this.input.sensitivity = this.settings.sensitivity
    this.sound.setVolumes(this.settings.sound, this.settings.music)
    saveSettings(this.settings)
  }

  private speak(lang: Lang): void {
    this.settings = withLanguage(this.settings, lang)
    setLanguage(lang)
    // На паузе картинка стоит: пусть новые подписи появятся сразу.
    this.pacer.wake()
    saveSettings(this.settings)
  }

  /** Экран настроек, который после смены языка открывается заново уже на нём. */
  private openSettings(back: () => void): void {
    const speak = (lang: Lang): void => {
      this.speak(lang)
      this.openSettings(back)
    }
    this.show(settingsScreen(this.settings, this.change, speak, back))
  }

  /** Новая карта готовится не мгновенно, поэтому сначала даём кнопке нажаться. */
  private refreshDemo(): void {
    window.clearTimeout(this.demoTimer)
    this.demoTimer = window.setTimeout(() => this.mode === 'menu' && this.swapSession(this.demo()), DEMO_DELAY)
  }

  readonly showMenu = (): void => {
    this.show(
      mainMenu(this.settings, {
        solo: () => this.show(soloScreen(this.settings, this.change, this.startSolo, this.showMenu)),
        create: this.rooms.create,
        join: () => this.rooms.askCode(),
        settings: () => this.openSettings(this.showMenu),
        help: () => this.show(helpScreen(this.showMenu)),
        change: this.change,
        speak: (lang) => {
          this.speak(lang)
          this.showMenu()
        },
      }),
    )
  }

  private readonly startSolo = (): void => {
    const { map, mode, teamSize, difficulty, name } = this.settings
    const team = Math.random() < 0.5 ? LIME : BERRY
    this.enterMatch(
      new HostSession({ map, mode, teamSize, difficulty, seed: randomSeed(), duration: devDuration() }, { id: HOST_ID, name, team }),
    )
  }

  enterMatch(session: Session): void {
    this.swapSession(session)
    this.mode = 'match'
    // Гость мог свернуть вкладку ещё до начала: кадров там нет, а такты уже нужны.
    this.keepTicking()
    this.paused = false
    this.input.selectWeapon(0)
    this.faceCenter()
    this.show(null)
    this.hud.show(true)
    void this.input.lock()
    // Гостю матч начинает создатель, а мышь браузер отдаёт только по клику самого игрока.
    window.setTimeout(() => this.mode === 'match' && !this.input.locked && !this.paused && this.show(readyScreen(this.resume)), LOCK_WAIT)
  }

  closeMatch(): void {
    if (this.mode === 'menu') return
    window.clearTimeout(this.relock)
    this.mode = 'menu'
    this.paused = false
    this.input.unlock()
    this.hud.show(false)
    this.swapSession(this.demo())
  }

  private readonly leaveMatch = (): void => {
    this.rooms.leave()
    this.closeMatch()
    this.showMenu()
  }

  private onLock(locked: boolean): void {
    if (this.mode !== 'match') return
    if (locked) {
      this.paused = false
      this.show(null)
    } else if (this.frameNow.phase !== 'ended') {
      this.pause()
    }
  }

  private pause(): void {
    this.paused = true
    const settings = (): void => {
      window.clearTimeout(this.relock)
      this.openSettings(open)
    }
    const open = (): void => this.show(pauseScreen(this.rooms.active, this.resume, settings, this.leaveMatch))
    open()
  }

  /** Браузер не отдаёт мышь сразу после Esc, поэтому пробуем ещё раз чуть позже. */
  private readonly resume = (): void => {
    window.clearTimeout(this.relock)
    void this.input.lock().then((ok) => {
      if (!ok) this.relock = window.setTimeout(() => this.mode === 'match' && void this.input.lock(), RELOCK_DELAY)
    })
  }

  private showResults(): void {
    window.clearTimeout(this.relock)
    this.mode = 'results'
    this.paused = false
    this.input.unlock()
    this.hud.show(false)
    const f = this.frameNow
    const guest = this.rooms.active && !this.rooms.isHost
    const screen = resultScreen({ winner: leaderOf(f.score), score: f.score, coverage: f.coverage }, f.self.team, f.actors, PAINT.cell * PAINT.cell, {
      again: guest ? null : this.rooms.isHost ? this.rooms.start : this.startSolo,
      lobby: this.rooms.isHost ? this.rooms.backToLobby : null,
      leave: this.leaveMatch,
    })
    // Матч может кончиться внезапно, а игрок ещё прыгает и стреляет: не даём случайно проскочить итоги.
    const actions = screen.querySelector<HTMLElement>('.row')
    if (actions) {
      actions.inert = true
      window.setTimeout(() => (actions.inert = false), CALM_DELAY)
    }
    this.show(screen, false)
  }

  /** Только для проверки в режиме разработки. */
  get debug(): { readonly frame: Frame; readonly session: Session; readonly input: InputManager; readonly view: GameView; readonly sound: SoundDirector } {
    return { frame: this.frameNow, session: this.session, input: this.input, view: this.view, sound: this.sound }
  }
}
