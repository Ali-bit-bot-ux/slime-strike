import type { MoveEvent } from './movement'
import type { Stamp } from './paint'
import type { PelletEnd } from './shots'
import type { Vec3 } from './vec'
import type { WeaponId } from './weapons'

export type Phase = 'countdown' | 'playing' | 'ended'

/** События мира. Их слушают графика, звук и сеть; на логику они не влияют. */
export type GameEvent =
  | {
      readonly k: 'shot'
      readonly id: number
      readonly weapon: WeaponId
      readonly origin: Vec3
      readonly ends: readonly PelletEnd[]
    }
  | { readonly k: 'paint'; readonly stamps: readonly Stamp[] }
  | { readonly k: 'hit'; readonly by: number; readonly to: number; readonly amount: number; readonly head: boolean }
  | { readonly k: 'kill'; readonly by: number; readonly to: number; readonly weapon: WeaponId; readonly head: boolean }
  | { readonly k: 'spawn'; readonly id: number }
  | { readonly k: 'move'; readonly id: number; readonly what: MoveEvent }
  | { readonly k: 'reload'; readonly id: number }
  | { readonly k: 'phase'; readonly phase: Phase }
