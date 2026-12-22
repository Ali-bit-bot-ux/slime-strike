import { BERRY, LIME, PAINT } from '../core/config'
import type { GameEvent } from '../core/events'
import { GameView } from '../render/gameView'
import { Hud } from '../ui/hud'
import {
  helpScreen,
  mainMenu,
  messageScreen,
  pauseScreen,
  resultScreen,
  settingsScreen,
  soloScreen,
} from '../ui/screens'
import type { Settings } from '../ui/settings'
import { cleanName, loadSettings, parseSettings, saveSettings } from '../ui/settings'
import type { Frame } from './frame'
import { HOST_ID, HostSession } from './hostSession'
import { InputManager } from './input'
import type { Session } from './session'

type Mode = 'menu' | 'match' | 'results'

const MAX_FRAME = 0.1
const RELOCK_DELAY = 1300
const RESULT_DELAY = 1400

/** Короткий матч для проверок: ?duration=20. В сборке параметр не действует. */
const devDuration = (): number | undefined =>
  import.meta.env.DEV ? Number(new URLSearchParams(location.search).get('duration')) || undefined : undefined

const randomSeed = (): number => Math.floor(Math.random() * 1e6) + 1

/** Главный цикл и переходы между экранами. */
export class Game {
  private settings: Settings = loadSettings()
  private mode: Mode = 'menu'
  private session: Session
  private paused = false
  private last = performance.now()
  private frameNow: Frame
  private readonly view: GameView
  private readonly hud: Hud
  private readonly input: InputManager
  private readonly ui: HTMLElement
  private readonly canvas: HTMLCanvasElement

  constructor(canvas: HTMLCanvasElement, hudRoot: HTMLElement, ui: HTMLElement) {
    this.ui = ui
    this.canvas = canvas
    this.view = new GameView(canvas)
    this.hud = new Hud(hudRoot)
    this.input = new InputManager(canvas, (locked) => this.onLock(locked))
    this.input.sensitivity = this.settings.sensitivity
    this.session = this.demo()
    this.frameNow = this.session.frame()
    canvas.addEventListener('click', () => {
      if (this.mode === 'match' && !this.paused) void this.input.lock()
    })
  }

  start(): void {
    this.view.warmUp()
    this.showMenu()
    requestAnimationFrame(this.loop)
  }

  /** Фон меню — настоящий матч ботов. */
  private demo(): HostSession {
    return new HostSession({ teamSize: 3, difficulty: 'normal', seed: randomSeed() }, null)
  }

  private readonly loop = (now: number): void => {
    requestAnimationFrame(this.loop)
    const dt = Math.min(MAX_FRAME, Math.max(0, (now - this.last) / 1000))
    this.last = now
    this.step(dt)
  }

  private step(dt: number): void {
    if (!this.paused) this.session.update(dt, this.input.read())
    const events = this.session.drain()
    this.frameNow = this.session.frame()
    this.react(events)
    const playing = this.mode !== 'menu'
    this.view.render(this.frameNow, events, dt, playing ? 'play' : 'orbit')
    if (playing) this.hud.update(this.frameNow, events, dt)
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
    if (this.mode === 'menu') {
      this.swapSession(this.demo())
      return
    }
    this.hud.shout('Стоп, краска!', 2)
    window.setTimeout(() => this.mode === 'match' && this.showResults(), RESULT_DELAY)
  }

  private swapSession(next: Session): void {
    this.session.dispose()
    this.session = next
    this.frameNow = next.frame()
  }

  // ---------- Экраны ----------

  private show(screen: HTMLElement | null): void {
    this.ui.replaceChildren(...(screen ? [screen] : []))
    const first = screen?.querySelector<HTMLElement>('.btn.main')
    first?.focus({ preventScroll: true })
  }

  private readonly change = (patch: Partial<Settings>): void => {
    const name = patch.name === undefined ? this.settings.name : cleanName(patch.name) || this.settings.name
    this.settings = parseSettings({ ...this.settings, ...patch, name })
    this.input.sensitivity = this.settings.sensitivity
    saveSettings(this.settings)
  }

  private readonly showMenu = (): void => {
    this.show(
      mainMenu(this.settings, {
        solo: () => this.show(soloScreen(this.settings, this.change, this.startSolo, this.showMenu)),
        create: () => this.show(messageScreen('Комнаты', 'Появятся на третьем этапе.', 'Понятно', this.showMenu)),
        join: () => this.show(messageScreen('Комнаты', 'Появятся на третьем этапе.', 'Понятно', this.showMenu)),
        settings: () => this.show(settingsScreen(this.settings, this.change, this.showMenu)),
        help: () => this.show(helpScreen(this.showMenu)),
        change: this.change,
      }),
    )
  }

  private readonly startSolo = (): void => {
    const { teamSize, difficulty, name } = this.settings
    const team = Math.random() < 0.5 ? LIME : BERRY
    this.enterMatch(new HostSession({ teamSize, difficulty, seed: randomSeed(), duration: devDuration() }, { id: HOST_ID, name, team }))
  }

  private enterMatch(session: Session): void {
    this.swapSession(session)
    this.mode = 'match'
    this.paused = false
    this.input.selectWeapon(0)
    this.faceCenter()
    this.show(null)
    this.hud.show(true)
    void this.input.lock()
  }

  private readonly leaveMatch = (): void => {
    this.mode = 'menu'
    this.paused = false
    this.input.unlock()
    this.hud.show(false)
    this.swapSession(this.demo())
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
    const again = (): void => this.show(pauseScreen(false, this.resume, () => this.show(settingsScreen(this.settings, this.change, again)), this.leaveMatch))
    again()
  }

  /** Браузер не отдаёт мышь сразу после Esc, поэтому пробуем ещё раз чуть позже. */
  private readonly resume = (): void => {
    void this.input.lock().then((ok) => {
      if (!ok) window.setTimeout(() => void this.input.lock(), RELOCK_DELAY)
    })
  }

  private showResults(): void {
    this.mode = 'results'
    this.input.unlock()
    this.hud.show(false)
    const f = this.frameNow
    const { lime, berry } = f.coverage
    const winner = lime === berry ? 0 : lime > berry ? LIME : BERRY
    this.show(
      resultScreen({ winner, coverage: f.coverage }, f.self.team, f.actors, PAINT.cell * PAINT.cell, {
        again: this.startSolo,
        leave: this.leaveMatch,
      }),
    )
  }

  /** Только для проверки в режиме разработки. */
  get debug(): { readonly game: Game; readonly frame: Frame; readonly session: Session; readonly input: InputManager; readonly view: GameView } {
    return { game: this, frame: this.frameNow, session: this.session, input: this.input, view: this.view }
  }

  get element(): HTMLCanvasElement {
    return this.canvas
  }
}
