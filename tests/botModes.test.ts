import { describe, expect, it } from 'vitest'
import { MAP_IDS } from '../src/core/maps'
import { goalFor } from '../src/core/mode'
import { simulateMatch } from '../src/core/simulate'
import { BotSquad } from '../src/core/squad'
import { World } from '../src/core/world'

describe.each(MAP_IDS)('боты на карте %s', (map) => {
  it('не застревают: каждый за 25 секунд обходит заметный кусок', () => {
    const w = new World(2, { map })
    const squad = new BotSquad(w, 'normal', 2)
    squad.fill(3)
    w.start()
    const cells = new Map<number, Set<string>>()
    for (let i = 0; i < 25 * 60; i++) {
      w.step(1 / 60, (a, dt) => squad.input(a, dt))
      w.drainEvents()
      for (const a of w.actors) {
        const key = `${Math.round(a.move.pos.x / 2)}:${Math.round(a.move.pos.z / 2)}`
        cells.set(a.id, (cells.get(a.id) ?? new Set()).add(key))
      }
    }
    for (const [id, set] of cells) expect(set.size, `бот ${id}`).toBeGreaterThan(9)
  })

  it('дерутся за трон', () => {
    const m = simulateMatch(3, 'normal', 5, { map, mode: 'throne', duration: 120 })
    expect(m.score.lime + m.score.berry).toBeGreaterThan(30)
    expect(m.turns).toBeGreaterThan(1)
  })

  it('доводят бойню до цели раньше, чем кончится время', () => {
    const goal = goalFor('brawl', 2)
    const all = [3, 4, 5].map((seed) => simulateMatch(2, 'normal', seed, { map, mode: 'brawl', goal }))
    const early = all.filter((m) => Math.max(m.score.lime, m.score.berry) === goal)
    expect(early.length).toBeGreaterThanOrEqual(2)
  })
})
