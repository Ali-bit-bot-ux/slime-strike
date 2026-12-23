import type { Difficulty } from './bot'
import { PAINT } from './config'
import { BotSquad } from './squad'
import type { MatchScore } from './mode'
import type { WorldOptions } from './world'
import { World } from './world'

export interface WeaponTally {
  readonly time: number
  readonly kills: number
  readonly painted: number
}

export interface MatchSummary {
  readonly lime: number
  readonly berry: number
  readonly kills: number
  readonly score: MatchScore
  /** Сколько секунд длился матч и сколько раз трон менял хозяина. */
  readonly seconds: number
  readonly turns: number
  readonly slimeShare: number
  readonly weapons: readonly WeaponTally[]
}

export { goalFor } from './mode'

const STEP = 1 / 60

/** Полный матч ботов без графики: нужен тестам и подбору баланса. */
export const simulateMatch = (teamSize: number, level: Difficulty, seed: number, options: Partial<WorldOptions> = {}): MatchSummary => {
  const w = new World(seed, options)
  const squad = new BotSquad(w, level, seed)
  squad.fill(teamSize)
  w.start()
  let tallies: readonly WeaponTally[] = [0, 1, 2].map(() => ({ time: 0, kills: 0, painted: 0 }))
  let slime = 0
  let alive = 0
  let seconds = 0
  let turns = 0
  while (w.phase !== 'ended') {
    const before = new Map(w.actors.map((a) => [a.id, a.stats]))
    const { holder } = w.score()
    if (w.phase === 'playing') seconds += STEP
    w.step(STEP, (a, dt) => squad.input(a, dt))
    if (w.score().holder !== holder) turns++
    w.drainEvents()
    const living = w.actors.filter((a) => a.alive)
    alive += living.length
    slime += living.filter((a) => a.move.form === 'slime').length
    tallies = tallies.map((t, i) =>
      living
        .filter((a) => a.weapon.current === i)
        .reduce((sum, a) => {
          const old = before.get(a.id)!
          const cells = a.stats.painted - old.painted
          return { time: sum.time + STEP, kills: sum.kills + a.stats.kills - old.kills, painted: sum.painted + cells * PAINT.cell * PAINT.cell }
        }, t),
    )
  }
  const c = w.paint.coverage()
  return {
    lime: c.lime,
    berry: c.berry,
    score: w.score(),
    seconds,
    turns,
    kills: w.actors.reduce((n, a) => n + a.stats.kills, 0),
    slimeShare: slime / Math.max(1, alive),
    weapons: tallies,
  }
}
