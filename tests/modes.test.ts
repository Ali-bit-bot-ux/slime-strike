import { describe, expect, it } from 'vitest'
import { BERRY, LIME, MATCH } from '../src/core/config'
import type { GameEvent } from '../src/core/events'
import { MAP_IDS } from '../src/core/maps'
import type { ModeId } from '../src/core/mode'
import { MODES, MODE_IDS, goalFor, leaderOf, modeIdOf } from '../src/core/mode'
import { makeStamp } from '../src/core/paint'
import { ThroneMeter } from '../src/core/throne'
import { vec, yawTo } from '../src/core/vec'
import type { WorldOptions } from '../src/core/world'
import { World, getArena } from '../src/core/world'
import { DT, input } from './helpers'

const advance = (w: World, seconds: number, src = () => input()): readonly GameEvent[] => {
  const out: GameEvent[] = []
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    w.step(DT, src)
    out.push(...w.drainEvents())
  }
  return out
}

const begin = (mode: ModeId, over: Partial<WorldOptions> = {}) => {
  const w = new World(1, { mode, ...over })
  w.addActor(1, 'А', LIME, 'local')
  w.addActor(2, 'Б', BERRY, 'remote')
  w.start()
  advance(w, MATCH.countdown + 0.02)
  return w
}

/** Заливает прямоугольник трона одной командой. */
const flood = (w: World, team: 1 | 2) => {
  const { halfX, halfZ } = w.map.throne
  for (let x = -halfX; x <= halfX; x++) for (let z = -halfZ; z <= halfZ; z++) for (const y of [0, 3]) w.paint.stamp(makeStamp(vec(x, y, z), 1.6, 3, team))
}

describe('режимы', () => {
  it('знают только своё имя', () => {
    for (const id of MODE_IDS) expect(modeIdOf(id)).toBe(id)
    for (const v of ['toString', '', 2, null]) expect(modeIdOf(v)).toBeNull()
  })

  it('цель растёт с размером команд только в бойне', () => {
    expect(goalFor('paint', 3)).toBe(0)
    expect(goalFor('throne', 1)).toBe(goalFor('throne', 3))
    expect(goalFor('brawl', 3)).toBeGreaterThan(goalFor('brawl', 1))
  })

  it('ведёт тот, у кого больше, поровну — ничья', () => {
    const s = { mode: 'brawl' as const, goal: 10, holder: 0 as const }
    expect(leaderOf({ ...s, lime: 3, berry: 1 })).toBe(LIME)
    expect(leaderOf({ ...s, lime: 3, berry: 4 })).toBe(BERRY)
    expect(leaderOf({ ...s, lime: 3, berry: 3 })).toBe(0)
  })
})

describe('«Закрась всё»', () => {
  it('счёт — доля пола, досрочно матч не кончается', () => {
    const w = begin('paint')
    flood(w, LIME)
    advance(w, 1)
    const s = w.score()
    expect(s.lime).toBe(w.paint.coverage().lime)
    expect(s.goal).toBe(0)
    expect(w.phase).toBe('playing')
  })
})

describe('«Сахарный трон»', () => {
  it.each(MAP_IDS)('на карте %s меряет краску только внутри трона', (id) => {
    const { map } = getArena(id)
    const w = new World(1, { map: id })
    const meter = new ThroneMeter(w.paint, map)
    expect(meter.share(LIME)).toBe(0)
    w.paint.stamp(makeStamp(map.spawns[0]!.pos, 2.3, 1, LIME))
    expect(meter.share(LIME)).toBe(0)
    flood(w, BERRY)
    expect(meter.share(BERRY)).toBeGreaterThan(0.95)
    flood(w, LIME)
    expect(meter.share(LIME)).toBeGreaterThan(0.95)
    expect(meter.share(LIME) + meter.share(BERRY)).toBeLessThanOrEqual(1)
  })

  it('пока трон ничей, очки стоят, а хозяин получает очко в секунду', () => {
    const w = begin('throne')
    advance(w, 2)
    expect(w.score()).toMatchObject({ lime: 0, berry: 0, holder: 0 })
    flood(w, LIME)
    advance(w, 5)
    expect(w.score().holder).toBe(LIME)
    expect(w.score().lime).toBeCloseTo(5, 1)
    expect(w.score().berry).toBe(0)
  })

  it('перекрасили трон — очки идут другой команде, набранное не сгорает', () => {
    const w = begin('throne')
    flood(w, LIME)
    advance(w, 3)
    flood(w, BERRY)
    advance(w, 2)
    expect(w.score().holder).toBe(BERRY)
    expect(w.score().lime).toBeCloseTo(3, 1)
    expect(w.score().berry).toBeCloseTo(2, 1)
  })

  it('небольшая потеря краски трон не отнимает, а половина — отнимает', () => {
    const w = new World(1, { mode: 'throne' })
    const meter = new ThroneMeter(w.paint, w.map)
    flood(w, LIME)
    expect(meter.holder(0)).toBe(LIME)
    w.paint.stamp(makeStamp(vec(3, 0, 0), 2, 1, BERRY))
    expect(meter.holder(LIME)).toBe(LIME)
    for (const z of [-3, 0, 3]) for (const x of [1, 3, 4]) for (const y of [0, 3]) w.paint.stamp(makeStamp(vec(x, y, z), 2.3, 1, BERRY))
    expect(meter.share(LIME)).toBeLessThan(0.5)
    expect(meter.holder(LIME)).not.toBe(LIME)
  })

  it('набрали цель — матч кончился сразу', () => {
    const w = begin('throne', { goal: 4 })
    flood(w, BERRY)
    const events = advance(w, 4.2)
    expect(w.phase).toBe('ended')
    expect(events.filter((e) => e.k === 'phase')).toEqual([{ k: 'phase', phase: 'ended' }])
    expect(w.score().berry).toBe(4)
    expect(w.result().winner).toBe(BERRY)
  })

  it('время вышло — побеждает тот, у кого больше очков, а не краски', () => {
    const w = begin('throne', { duration: 4 })
    flood(w, BERRY)
    advance(w, 2)
    for (let x = -18; x < 18; x += 2) for (let z = -13; z < 13; z += 2) if (Math.abs(x) > 7 || Math.abs(z) > 6) w.paint.stamp(makeStamp(vec(x, 0, z), 2.3, 1, LIME))
    advance(w, 2.1)
    expect(w.phase).toBe('ended')
    expect(w.paint.coverage().lime).toBeGreaterThan(w.paint.coverage().berry)
    expect(w.result().winner).toBe(BERRY)
  })
})

describe('«Желейная бойня»', () => {
  const popFoe = (w: World) => {
    const a = w.actor(1)!
    const b = w.actor(2)!
    w.acceptRemote(2, { ...b.move, pos: { x: a.move.pos.x + 2, y: 0, z: a.move.pos.z } }, 0, 0, 0)
    advance(w, MATCH.spawnProtect + 0.1)
    w.acceptRemote(2, w.actor(2)!.move, 0, 0, 0)
    const yaw = yawTo(a.move.pos, w.actor(2)!.move.pos)
    return advance(w, 1.2, () => input({ fire: true, yaw, pitch: -0.32 }))
  }

  it('очко за каждого выбитого, краска в счёт не идёт', () => {
    const w = begin('brawl', { goal: 5 })
    flood(w, BERRY)
    expect(popFoe(w).some((e) => e.k === 'kill')).toBe(true)
    expect(w.score()).toMatchObject({ mode: 'brawl', lime: 1, berry: 0, goal: 5 })
    expect(w.phase).toBe('playing')
  })

  it('последний выбитый кончает матч', () => {
    const w = begin('brawl', { goal: 1 })
    popFoe(w)
    expect(w.phase).toBe('ended')
    expect(w.result().winner).toBe(LIME)
    expect(w.actor(2)!.alive).toBe(false)
  })

  it('счёт команды не пропадает, если меткий игрок вышел', () => {
    const w = begin('brawl', { goal: 5 })
    popFoe(w)
    w.removeActor(1)
    expect(w.score().lime).toBe(1)
  })

  it('время матча у каждого режима своё', () => {
    for (const id of MODE_IDS) expect(begin(id).phaseLeft).toBeCloseTo(MODES[id].duration, 1)
  })
})
