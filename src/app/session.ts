import type { PlayerInput } from '../core/actor'
import type { GameEvent } from '../core/events'
import type { Frame } from './frame'

/**
 * Матч с точки зрения этого браузера. Экрану всё равно, кто считает мир:
 * свой браузер или создатель комнаты на другом конце.
 */
export interface Session {
  readonly selfId: number
  update(dt: number, input: PlayerInput): void
  frame(): Frame
  /** События с прошлого вызова: для эффектов, звуков и подсказок. */
  drain(): readonly GameEvent[]
  dispose(): void
}
