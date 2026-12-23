import type { Team } from './config'
import { BERRY, LIME, MATCH } from './config'

/** Закрась всё, Сахарный трон, Желейная бойня. */
export type ModeId = 'paint' | 'throne' | 'brawl'
export const MODE_IDS: readonly ModeId[] = ['paint', 'throne', 'brawl']

export interface ModeRules {
  /** Предел времени в секундах. */
  readonly duration: number
  /** Сколько очков нужно для досрочной победы: база и прибавка за каждого игрока команды. 0 — играем до конца времени. */
  readonly goal: number
  readonly goalPerPlayer: number
}

export const MODES: Readonly<Record<ModeId, ModeRules>> = {
  paint: { duration: MATCH.duration, goal: 0, goalPerPlayer: 0 },
  throne: { duration: 240, goal: 60, goalPerPlayer: 0 },
  brawl: { duration: 240, goal: 4, goalPerPlayer: 6 },
}

export const modeIdOf = (v: unknown): ModeId | null => MODE_IDS.find((id) => id === v) ?? null

export const goalFor = (mode: ModeId, teamSize: number): number => MODES[mode].goal + MODES[mode].goalPerPlayer * teamSize

/** Счёт матча. В «Закрась всё» это доли пола, на троне секунды, в бойне выбитые. */
export interface MatchScore {
  readonly mode: ModeId
  readonly lime: number
  readonly berry: number
  readonly goal: number
  /** Чей сейчас трон. */
  readonly holder: Team | 0
}

export const leaderOf = (s: Pick<MatchScore, 'lime' | 'berry'>): Team | 0 =>
  s.lime === s.berry ? 0 : s.lime > s.berry ? LIME : BERRY
