import type { PlayerInput } from '../core/actor'
import { clamp } from '../core/vec'
import type { WeaponId } from '../core/weapons'

const BASE_SENS = 0.0022
/** Chrome иногда присылает один огромный рывок мыши: такие события пропускаем. */
const MAX_JUMP = 400
const PITCH_LIMIT = 1.54
const GAME_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'KeyR', 'Digit1', 'Digit2', 'Digit3', 'ShiftLeft', 'ShiftRight'])

/** Клавиатура и мышь. Взгляд обновляется прямо в событии, без ожидания кадра. */
export class InputManager {
  yaw = 0
  pitch = 0
  sensitivity = 1
  private readonly keys = new Set<string>()
  private fire = false
  private tapped = false
  private reload = false
  private jumpTap = false
  private weapon: WeaponId = 0
  private readonly target: HTMLElement
  private readonly onLock: (locked: boolean) => void

  constructor(target: HTMLElement, onLock: (locked: boolean) => void) {
    this.target = target
    this.onLock = onLock
    document.addEventListener('keydown', this.keyDown)
    document.addEventListener('keyup', this.keyUp)
    document.addEventListener('mousemove', this.mouseMove)
    document.addEventListener('mousedown', this.mouseDown)
    document.addEventListener('mouseup', this.mouseUp)
    document.addEventListener('pointerlockchange', () => {
      if (!this.locked) this.release()
      this.onLock(this.locked)
    })
    window.addEventListener('blur', () => this.release())
  }

  get locked(): boolean {
    return document.pointerLockElement === this.target
  }

  /** Захват мыши. false — браузер отказал (например, сразу после Esc). */
  async lock(): Promise<boolean> {
    if (this.locked) return true
    try {
      await this.target.requestPointerLock({ unadjustedMovement: true })
      return true
    } catch {
      try {
        await this.target.requestPointerLock()
        return true
      } catch {
        return false
      }
    }
  }

  unlock(): void {
    if (this.locked) document.exitPointerLock()
  }

  look(yaw: number, pitch: number): void {
    this.yaw = yaw
    this.pitch = pitch
  }

  selectWeapon(w: WeaponId): void {
    this.weapon = w
  }

  private release(): void {
    this.keys.clear()
    this.fire = false
    this.tapped = false
    this.jumpTap = false
  }

  private readonly keyDown = (e: KeyboardEvent): void => {
    // Обычно мышь по Esc отпускает сам браузер, но полагаться на это нельзя.
    if (e.code === 'Escape') this.unlock()
    if (!this.locked || !GAME_KEYS.has(e.code)) return
    e.preventDefault()
    if (e.repeat) return
    this.keys.add(e.code)
    if (e.code === 'KeyR') this.reload = true
    if (e.code === 'Space') this.jumpTap = true
    if (e.code.startsWith('Digit')) this.weapon = (Number(e.code.slice(5)) - 1) as WeaponId
  }

  private readonly keyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code)
  }

  private readonly mouseMove = (e: MouseEvent): void => {
    if (!this.locked || Math.abs(e.movementX) > MAX_JUMP || Math.abs(e.movementY) > MAX_JUMP) return
    const k = BASE_SENS * this.sensitivity
    this.yaw -= e.movementX * k
    this.pitch = clamp(this.pitch - e.movementY * k, -PITCH_LIMIT, PITCH_LIMIT)
  }

  private readonly mouseDown = (e: MouseEvent): void => {
    if (!this.locked || e.button !== 0) return
    this.fire = true
    this.tapped = true
  }

  private readonly mouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.fire = false
  }

  private axis(plus: string, minus: string): number {
    return (this.keys.has(plus) ? 1 : 0) - (this.keys.has(minus) ? 1 : 0)
  }

  /** Кнопки на этот кадр. Короткий клик не теряется, даже если уместился между кадрами. */
  read(): PlayerInput {
    const out: PlayerInput = {
      forward: this.axis('KeyW', 'KeyS'),
      strafe: this.axis('KeyD', 'KeyA'),
      yaw: this.yaw,
      pitch: this.pitch,
      jump: this.keys.has('Space') || this.jumpTap,
      slime: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
      fire: this.fire || this.tapped,
      reload: this.reload,
      weapon: this.weapon,
    }
    this.tapped = false
    this.reload = false
    this.jumpTap = false
    return out
  }
}
