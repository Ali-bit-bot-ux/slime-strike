import { describe, expect, it } from 'vitest'
import type { Difficulty } from '../src/core/bot'
import { BERRY, LIME } from '../src/core/config'
import { buildNav, findPath, nearestNode } from '../src/core/nav'
import { BotSquad } from '../src/core/squad'
import { vec } from '../src/core/vec'
import { World, getArena } from '../src/core/world'

const nav = buildNav(getArena().map)

const play = (teamSize: number, seconds: number, seed: number, level: Difficulty = 'normal') => {
  const w = new World(seed)
  const squad = new BotSquad(w, level, seed)
  squad.fill(teamSize)
  w.start()
  const seen = new Set<string>()
  for (let i = 0; i < seconds * 60; i++) {
    w.step(1 / 60, (a, dt) => squad.input(a, dt))
    for (const e of w.drainEvents()) seen.add(e.k === 'move' ? `move:${e.what}` : e.k)
  }
  return { w, seen }
}

describe('навигация', () => {
  it('связывает базы, балконы и мост', () => {
    const base = nearestNode(nav, vec(-19.5, 0, 0))
    for (const p of [vec(19.5, 0, 0), vec(0, 3, -13), vec(0, 3, 0), vec(0, 3, 13), vec(0, 0, 0)]) {
      const to = nearestNode(nav, p)
      expect(nav.nodes[to]!.pos.y).toBeCloseTo(p.y)
      expect(findPath(nav, base, to).length, `нет дороги к ${JSON.stringify(p)}`).toBeGreaterThan(3)
    }
  })

  it('не оставляет тупиков: с любой точки можно вернуться на базу', () => {
    const base = nearestNode(nav, vec(-19.5, 0, 0))
    const back = nav.nodes.filter((n) => findPath(nav, n.id, base).length === 0 && n.id !== base)
    expect(back.map((n) => n.pos)).toEqual([])
  })
})

describe('боты', () => {
  it('за минуту красят, стреляют, плавают слизью и выбивают друг друга', () => {
    const { w, seen } = play(3, 60, 4)
    const c = w.paint.coverage()
    expect(c.lime + c.berry).toBeGreaterThan(0.35)
    expect(c.lime).toBeGreaterThan(0.08)
    expect(c.berry).toBeGreaterThan(0.08)
    for (const k of ['shot', 'hit', 'kill', 'spawn', 'move:enter']) expect(seen).toContain(k)
  }, 30000)

  it('не застревают: каждый бот за 25 секунд заметно двигается', () => {
    const w = new World(2)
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
    for (const [id, set] of cells) expect(set.size, `бот ${id}`).toBeGreaterThan(12)
  }, 30000)

  it('освобождают место человеку', () => {
    const w = new World(1)
    const squad = new BotSquad(w, 'easy', 1)
    w.addActor(1, 'Человек', LIME, 'local')
    squad.fill(2)
    expect(w.teamCount(LIME)).toBe(2)
    expect(w.teamCount(BERRY)).toBe(2)
    expect(new Set(w.actors.map((a) => a.name)).size).toBe(4)
    expect(squad.release(LIME)).toBe(true)
    expect(squad.release(LIME)).toBe(false)
    expect(w.teamCount(LIME)).toBe(1)
  })
})
