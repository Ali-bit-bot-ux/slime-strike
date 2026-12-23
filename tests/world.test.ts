import { describe, expect, it } from 'vitest'
import { BERRY, LIME, MATCH } from '../src/core/config'
import type { GameEvent } from '../src/core/events'
import { yawTo } from '../src/core/vec'
import { World } from '../src/core/world'
import { DT, input } from './helpers'

const advance = (w: World, seconds: number, src = () => input()): readonly GameEvent[] => {
  const out: GameEvent[] = []
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    w.step(DT, src)
    out.push(...w.drainEvents())
  }
  return out
}

const duel = (duration?: number) => {
  const w = new World(1, { duration })
  w.addActor(1, 'А', LIME, 'local')
  w.addActor(2, 'Б', BERRY, 'remote')
  w.start()
  advance(w, MATCH.countdown + 0.05)
  return w
}

/** Ставит соперника прямо перед первым игроком. */
const faceOff = (w: World) => {
  const a = w.actor(1)!
  const b = w.actor(2)!
  w.acceptRemote(2, { ...b.move, pos: { x: a.move.pos.x + 2, y: 0, z: a.move.pos.z } }, 0, 0, 0)
  advance(w, MATCH.spawnProtect + 0.1)
  w.acceptRemote(2, w.actor(2)!.move, 0, 0, 0)
  const from = w.actor(1)!.move.pos
  return input({ fire: true, yaw: yawTo(from, w.actor(2)!.move.pos), pitch: -0.32 })
}

describe('матч', () => {
  it('отсчёт, игра и финал идут по порядку', () => {
    const w = new World(1, { duration: 2 })
    w.addActor(1, 'А', LIME, 'local')
    w.start()
    expect(w.phase).toBe('countdown')
    const x = w.actor(1)!.move.pos.x
    advance(w, 1, () => input({ forward: 1 }))
    expect(w.actor(1)!.move.pos.x).toBeCloseTo(x)
    advance(w, 2.1)
    expect(w.phase).toBe('playing')
    const events = advance(w, 2.1)
    expect(w.phase).toBe('ended')
    expect(events).toContainEqual({ k: 'phase', phase: 'ended' })
  })

  it('побеждает закрасивший больше пола, поровну — ничья', () => {
    const w = new World(1, { duration: 60 })
    w.addActor(1, 'А', LIME, 'local')
    w.start()
    advance(w, 6, () => input({ fire: true, pitch: -0.4, yaw: -1.5, forward: 1 }))
    expect(w.result().winner).toBe(LIME)
    w.paint.clear()
    expect(w.result().winner).toBe(0)
  })

  it('в начале у команд поровну краски', () => {
    const w = new World(1)
    w.start()
    const c = w.paint.coverage()
    expect(Math.abs(c.lime - c.berry)).toBeLessThan(0.002)
    expect(c.lime).toBeGreaterThan(0.01)
  })

  it('выбитый лопается кляксой и возвращается через 3 секунды', () => {
    const w = duel()
    const inp = faceOff(w)
    const events = advance(w, 1.2, () => inp)
    expect(events.some((e) => e.k === 'hit')).toBe(true)
    const kill = events.find((e) => e.k === 'kill')
    expect(kill).toMatchObject({ by: 1, to: 2 })
    expect(w.actor(2)!.alive).toBe(false)
    expect(w.actor(1)!.stats.kills).toBe(1)
    expect(w.actor(2)!.stats.deaths).toBe(1)
    const left = w.actor(2)!.respawnLeft
    expect(left).toBeGreaterThan(2)
    const epoch = w.actor(2)!.epoch
    advance(w, left + 0.05)
    expect(w.actor(2)!.alive).toBe(true)
    expect(w.actor(2)!.hp).toBe(100)
    expect(w.actor(2)!.epoch).toBe(epoch + 1)
    expect(w.actor(2)!.move.pos.x).toBeGreaterThan(15)
  })

  it('после появления короткая неуязвимость', () => {
    const w = new World(1)
    w.addActor(1, 'А', LIME, 'local')
    w.addActor(2, 'Б', BERRY, 'remote')
    w.start()
    expect(w.actor(2)!.protectLeft).toBe(MATCH.spawnProtect)
  })

  it('здоровье восстанавливается после паузы', () => {
    const w = duel()
    const inp = faceOff(w)
    advance(w, 0.15, () => inp)
    const hurt = w.actor(2)!.hp
    expect(hurt).toBeLessThan(100)
    advance(w, MATCH.regenDelay - 0.3)
    expect(w.actor(2)!.hp).toBe(hurt)
    advance(w, 6)
    expect(w.actor(2)!.hp).toBe(100)
  })

  it('чужой выстрел по сети не проходит из слизи и после смерти', () => {
    const w = duel()
    const b = w.actor(2)!
    const req = { seq: 1, weapon: 0 as const, origin: { ...b.move.pos, y: 1.45 }, dir: { x: -1, y: 0, z: 0 }, spread: 0 }
    w.acceptRemote(2, { ...b.move, form: 'slime' }, 0, 0, 0)
    w.drainEvents()
    w.fireRemote(2, req, w.time)
    expect(w.drainEvents()).toHaveLength(0)
    w.acceptRemote(2, { ...b.move, form: 'human' }, 0, 0, 0)
    w.fireRemote(2, req, w.time)
    expect(w.drainEvents().some((e) => e.k === 'shot')).toBe(true)
  })

  it('новичок попадает туда, где меньше людей и есть бот', () => {
    const w = new World(1)
    w.addActor(1, 'А', LIME, 'local')
    expect(w.teamForNewcomer()).toBeNull()
    w.addActor(100, 'бот', BERRY, 'bot')
    expect(w.teamForNewcomer()).toBe(BERRY)
    w.addActor(101, 'бот', LIME, 'bot')
    expect(w.teamForNewcomer()).toBe(BERRY)
  })
})
