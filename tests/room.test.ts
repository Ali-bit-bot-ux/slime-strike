import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PlayerInput } from '../src/core/actor'
import { BERRY, LIME } from '../src/core/config'
import type { GameEvent } from '../src/core/events'
import { leaderOf } from '../src/core/mode'
import { makeStamp } from '../src/core/paint'
import { vec } from '../src/core/vec'
import type { ClientLobby, EndReason } from '../src/net/clientRoom'
import { ClientRoom } from '../src/net/clientRoom'
import type { ClientSession } from '../src/net/clientSession'
import { HostRoom } from '../src/net/hostRoom'
import type { LobbyRules } from '../src/net/protocol'
import { encodeClient } from '../src/net/protocol'
import type { HostTransport, Link } from '../src/net/transport'
import { memoryPair } from '../src/net/transport'
import { input } from './helpers'

const DT = 1 / 60

/** Комната и гости в одном процессе: сеть заменена парой каналов. */
class Bench {
  time = 0
  readonly transport: HostTransport = { code: 'TESTAA', onLink: null, close: () => undefined }
  readonly host: HostRoom
  readonly guests: Guest[] = []

  constructor(teamSize = 2, rules: Partial<LobbyRules> = {}) {
    const lobby: LobbyRules = { map: 'tray', mode: 'paint', teamSize, difficulty: 'easy', ...rules }
    this.host = new HostRoom(this.transport, 'Создатель', lobby, () => this.time * 1000)
  }

  join(name = 'Гость'): Guest {
    const [near, far] = memoryPair()
    this.transport.onLink!(far)
    const g = new Guest(near, name)
    this.guests.push(g)
    return g
  }

  run(seconds: number, hostInput: PlayerInput = input(), guestInput: PlayerInput = input()): void {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      this.time += DT
      for (const g of this.guests) g.session?.update(DT, guestInput)
      this.host.session?.update(DT, hostInput)
      this.host.session?.drain()
      for (const g of this.guests) if (g.session) g.seen.push(...g.session.drain())
    }
  }

  close(): void {
    this.host.close()
    for (const g of this.guests) g.room.leave()
  }
}

class Guest {
  readonly room: ClientRoom
  readonly link: Link
  session: ClientSession | null = null
  lobby: ClientLobby | null = null
  ended: EndReason | null = null
  stopped = 0
  readonly seen: GameEvent[] = []

  constructor(link: Link, name: string) {
    this.link = link
    this.room = new ClientRoom(link, name, {
      onLobby: (l) => (this.lobby = l),
      onMatch: (s) => (this.session = s),
      onStop: () => ((this.session = null), this.stopped++),
      onEnd: (why) => (this.ended = why),
    })
  }
}

let bench: Bench
const open = (size?: number, rules?: Partial<LobbyRules>) => (bench = new Bench(size, rules))
afterEach(() => bench.close())

describe('лобби', () => {
  it('раскладывает гостей по командам и меняет команду', () => {
    const b = open(2)
    const g = b.join('Вася')
    expect(g.lobby!.members.map((m) => m.team)).toEqual([LIME, BERRY])
    g.room.swap()
    expect(g.lobby!.members[1]!.team).toBe(LIME)
    b.host.swap(1)
    expect(g.lobby!.members[0]!.team).toBe(BERRY)
  })

  it('гость видит выбранные карту и режим и узнаёт об их смене', () => {
    const b = open(2, { map: 'cake', mode: 'throne' })
    const g = b.join()
    expect(g.lobby).toMatchObject({ map: 'cake', mode: 'throne' })
    b.host.configure({ map: 'fridge' })
    expect(g.lobby).toMatchObject({ map: 'fridge', mode: 'throne', teamSize: 2, difficulty: 'easy' })
    b.host.configure({ mode: 'brawl', difficulty: 'hard' })
    expect(b.host.settings).toEqual({ map: 'fridge', mode: 'brawl', teamSize: 2, difficulty: 'hard' })
  })

  it('увеличивает команды под гостей, а седьмому отказывает', () => {
    const b = open(1)
    const names = Array.from({ length: 5 }, () => b.join('Тёзка'))
    expect(b.host.settings.teamSize).toBe(3)
    expect(new Set(b.host.members.map((m) => m.name)).size).toBe(6)
    expect(b.join().ended).toBe('full')
    expect(names[4]!.lobby!.members).toHaveLength(6)
    b.host.configure({ teamSize: 1 })
    expect(b.host.settings.teamSize).toBe(3)
  })

  it('не пускает другую версию игры и не слушает без приветствия', () => {
    const b = open()
    const [near, far] = memoryPair()
    const got: unknown[] = []
    near.onMessage = (m) => got.push(m)
    b.transport.onLink!(far)
    near.send(encodeClient({ t: 'swap' }))
    expect(b.host.members).toHaveLength(1)
    near.send(encodeClient({ t: 'hello', version: 999, name: 'Старый' }))
    expect(String(got[0])).toContain('version')
    expect(b.host.members).toHaveLength(1)
  })
})

describe('матч по сети', () => {
  it('гость видит тот же счёт и ту же краску', () => {
    const b = open(2)
    const g = b.join()
    b.host.startMatch(5)
    b.run(14, input({ fire: true, pitch: -0.4, yaw: -1.2, forward: 1 }), input({ fire: true, pitch: -0.4, yaw: 1.2, forward: 1 }))
    const world = b.host.session!.world
    expect(g.session!.frame().paint.hash()).toBe(world.paint.hash())
    expect(g.session!.frame().coverage).toEqual(world.paint.coverage())
    expect(g.session!.frame().phaseLeft).toBeCloseTo(world.phaseLeft, 0)
    expect(world.actor(g.room.selfId)!.stats.painted).toBeGreaterThan(200)
  })

  it.each([['cake', 'throne'], ['fridge', 'brawl'], ['fridge', 'throne']] as const)('карта %s и режим %s одинаковы у всех', (map, mode) => {
    const b = open(3, { map, mode, difficulty: 'hard' })
    const g = b.join()
    b.host.startMatch(7)
    b.run(25, input({ fire: true, pitch: -0.4, yaw: -1.4, forward: 1 }), input({ fire: true, pitch: -0.4, yaw: 1.4, forward: 1 }))
    const world = b.host.session!.world
    const seen = g.session!.frame()
    expect(seen.map.id).toBe(map)
    expect(seen.paint.hash()).toBe(world.paint.hash())
    const real = world.score()
    expect(seen.score).toMatchObject({ mode, goal: real.goal, holder: real.holder })
    expect(Math.abs(seen.score.lime - real.lime)).toBeLessThan(0.2)
    expect(Math.abs(seen.score.berry - real.berry)).toBeLessThan(0.2)
    expect(g.ended).toBeNull()
  })

  it('досрочную победу гость видит с тем же счётом', () => {
    const b = open(1, { mode: 'throne' })
    const g = b.join()
    const s = b.host.startMatch(5)
    b.run(3.2)
    for (let x = -5; x <= 5; x++) for (let z = -4; z <= 4; z++) for (const y of [0, 3]) s.world.paint.stamp(makeStamp(vec(x, y, z), 1.6, 1, BERRY))
    b.run(s.world.goal + 1)
    expect(s.world.phase).toBe('ended')
    expect(g.session!.frame().phase).toBe('ended')
    expect(g.session!.frame().score).toEqual(s.world.score())
    expect(g.seen).toContainEqual({ k: 'phase', phase: 'ended' })
  })

  it.each([[59.967, 60], [30.04, 30.01]])('при счёте %f : %f победитель у гостя тот же', (lime, berry) => {
    const b = open(1, { mode: 'throne' })
    const g = b.join()
    const s = b.host.startMatch(5)
    b.run(3.2)
    ;(s.world as unknown as { points: readonly [number, number] }).points = [lime, berry]
    b.run(0.2)
    expect(g.session!.frame().score).toEqual(s.world.score())
    expect(leaderOf(g.session!.frame().score)).toBe(lime > berry ? LIME : BERRY)
  })

  it('опоздавший попадает на ту же карту', () => {
    const b = open(2, { map: 'cake', mode: 'brawl' })
    b.host.startMatch(8)
    b.run(6)
    b.host.configure({ map: 'tray' })
    const g = b.join('Опоздун')
    expect(g.session!.frame().map.id).toBe('cake')
    expect(g.session!.frame().score.mode).toBe('brawl')
  })

  it('создатель видит движение гостя, а гость — движение создателя', () => {
    const b = open(1)
    const g = b.join()
    b.host.startMatch(5)
    b.run(3.2)
    const id = g.room.selfId
    const before = b.host.session!.world.actor(id)!.move.pos
    b.run(1, input({ forward: 1, yaw: 0 }), input({ forward: 1, yaw: 0 }))
    const after = b.host.session!.world.actor(id)!.move.pos
    expect(before.z - after.z).toBeGreaterThan(4)
    const own = g.session!.frame().self.move.pos
    expect(Math.abs(own.z - after.z)).toBeLessThan(0.3)
    const seen = g.session!.frame().actors.find((a) => a.id === 1)!
    const real = b.host.session!.world.actor(1)!.move.pos
    expect(Math.abs(seen.pos.z - real.z)).toBeLessThan(1)
  })

  it('попадание гостя считает создатель, гость узнаёт о нём', () => {
    const b = open(1)
    const g = b.join()
    const s = b.host.startMatch(5)
    b.run(5)
    const me = s.world.actor(g.room.selfId)!
    // Создателя ставим перед гостем через его же движение по миру.
    const table = (s.world as unknown as { table: Map<number, unknown> }).table
    const host = s.world.actor(1)!
    table.set(1, { ...host, protectLeft: 0, move: { ...host.move, pos: { ...me.move.pos, x: me.move.pos.x - 2.5 } } })
    b.run(1.6, input(), input({ fire: true, yaw: Math.PI / 2, pitch: -0.25 }))
    expect(g.seen.some((e) => e.k === 'hit' && e.by === g.room.selfId)).toBe(true)
    expect(g.seen.some((e) => e.k === 'kill' && e.to === 1)).toBe(true)
    expect(s.world.actor(g.room.selfId)!.stats.kills).toBe(1)
    expect(g.session!.frame().actors.find((a) => a.id === 1)!.alive).toBe(false)
  })

  it('опоздавший получает текущую краску и место бота', () => {
    const b = open(2)
    b.host.startMatch(8)
    b.run(10, input({ fire: true, pitch: -0.5, forward: 1 }))
    const world = b.host.session!.world
    const bots = world.actors.filter((a) => a.control === 'bot').length
    const g = b.join('Опоздун')
    expect(world.actors.filter((a) => a.control === 'bot')).toHaveLength(bots - 1)
    expect(world.actors).toHaveLength(4)
    expect(g.session!.frame().paint.hash()).toBe(world.paint.hash())
    b.run(2)
    expect(g.session!.frame().paint.hash()).toBe(world.paint.hash())
    expect(g.session!.frame().actors).toHaveLength(4)
  })

  it('третьему в матче двух людей места хватает: команды растут', () => {
    const b = open(1)
    b.join('Второй')
    b.host.startMatch(8)
    b.run(4)
    const g = b.join('Третий')
    const world = b.host.session!.world
    expect(g.ended).toBeNull()
    expect(world.actor(g.room.selfId)!.control).toBe('remote')
    expect([world.teamCount(LIME), world.teamCount(BERRY)]).toEqual([2, 2])
  })

  it('вошедший на экране итогов ждёт в лобби и попадает в следующий матч', () => {
    const b = open(2)
    b.host.startMatch(8, 2)
    b.run(6)
    const before = b.host.session!.world.paint.hash()
    const g = b.join('Поздний')
    expect(g.session).toBeNull()
    expect(g.lobby!.members).toHaveLength(2)
    expect(b.host.session!.world.paint.hash()).toBe(before)
    b.host.startMatch(9)
    expect(g.session).not.toBeNull()
  })

  it('уход гостя после финала не меняет счёт', () => {
    const b = open(2)
    const g = b.join()
    b.host.startMatch(8, 2)
    b.run(6)
    const before = b.host.session!.world.paint.hash()
    g.room.leave()
    expect(b.host.session!.world.paint.hash()).toBe(before)
  })

  it('ушедшего заменяет бот', () => {
    const b = open(1)
    const g = b.join()
    b.host.startMatch(8)
    b.run(4)
    g.room.leave()
    b.run(0.1)
    expect(b.host.session!.world.actors.map((a) => a.control)).toEqual(['local', 'bot'])
  })

  it('разошедшуюся краску гость запрашивает заново', () => {
    const b = open(1)
    const g = b.join()
    b.host.startMatch(8)
    b.run(4)
    g.session!.frame().paint.stamp(makeStamp(vec(0, 0, 0), 2, 1, LIME))
    b.run(4.5)
    expect(g.session!.frame().paint.hash()).toBe(b.host.session!.world.paint.hash())
  })

  it('возвращает телепортировавшегося гостя', () => {
    const b = open(1)
    const g = b.join()
    b.host.startMatch(8)
    b.run(4)
    const world = b.host.session!.world
    const a = world.actor(g.room.selfId)!
    g.link.send(encodeClient({
      t: 'state',
      report: { epoch: a.epoch, pos: { ...a.move.pos, x: -a.move.pos.x }, vel: vec(0, 0, 0), yaw: 0, pitch: 0, form: 'human', climb: -1, weapon: 0 },
    }))
    expect(world.actor(g.room.selfId)!.move.pos).toEqual(a.move.pos)
    expect(world.actor(g.room.selfId)!.epoch).toBe(a.epoch + 1)
    b.run(0.3)
    expect(g.session!.frame().self.move.pos.x).toBeCloseTo(a.move.pos.x, 1)
  })

  it('не верит слизи без краски и скорострельности сверх меры', () => {
    const b = open(1)
    const g = b.join()
    b.host.startMatch(8)
    b.run(4)
    const world = b.host.session!.world
    const a = world.actor(g.room.selfId)!
    world.paint.clear()
    const base = { epoch: a.epoch, pos: a.move.pos, vel: vec(0, 0, 0), yaw: 0, pitch: 0, climb: -1, weapon: 0 as const }
    g.link.send(encodeClient({ t: 'state', report: { ...base, form: 'slime' } }))
    expect(world.poseAt(a.id, world.time)!.submerged).toBe(false)
    g.link.send(encodeClient({ t: 'state', report: { ...base, form: 'human' } }))
    world.drainEvents()
    for (let i = 0; i < 40; i++) {
      g.link.send(encodeClient({
        t: 'shot', viewTime: world.time,
        shot: { seq: i, weapon: 0, origin: { ...a.move.pos, y: a.move.pos.y + 1.45 }, dir: vec(0, 0, -1), spread: 0 },
      }))
    }
    expect(world.drainEvents().filter((e) => e.k === 'shot').length).toBeLessThanOrEqual(4)
  })
})

describe('разрывы связи', () => {
  it('гость узнаёт, что создатель закрыл комнату', () => {
    const b = open()
    const g = b.join()
    b.host.close()
    expect(g.ended).toBe('host-left')
  })

  it('возврат создателя в лобби останавливает матч у гостя', () => {
    const b = open()
    const g = b.join()
    b.host.startMatch(1)
    expect(g.session).not.toBeNull()
    b.host.stopMatch()
    expect(g.stopped).toBe(1)
    expect(g.session).toBeNull()
  })

  it('тишина в матче распознаётся как потеря связи', () => {
    vi.useFakeTimers()
    const b = open()
    const g = b.join()
    b.host.startMatch(1)
    vi.advanceTimersByTime(10000)
    expect(g.ended).toBe('lost')
    vi.useRealTimers()
  })

  it('молчаливые соединения не занимают комнату', () => {
    vi.useFakeTimers()
    const b = open()
    const closed: number[] = []
    for (let i = 0; i < 14; i++) {
      const [near, far] = memoryPair()
      near.onClose = () => closed.push(i)
      b.transport.onLink!(far)
    }
    expect(closed).toEqual([12, 13])
    b.time += 10
    vi.advanceTimersByTime(2100)
    expect(closed).toHaveLength(14)
    vi.useRealTimers()
    expect(b.join().lobby).not.toBeNull()
  })

  it('поток просьб не разоряет создателя и не выкидывает честных', () => {
    const b = open(2)
    const bad = b.join('Вредина')
    const good = b.join('Честный')
    let lobbies = 0
    b.host.onChange = () => lobbies++
    for (let i = 0; i < 100; i++) bad.link.send('{"t":"swap"}')
    expect(lobbies).toBeLessThanOrEqual(1)
    b.host.startMatch(3)
    b.run(4)
    let sent = 0
    const real = bad.link.onMessage!
    bad.link.onMessage = (m) => (sent++, real(m))
    for (let i = 0; i < 50; i++) bad.link.send('{"t":"resync"}')
    expect(sent).toBeLessThanOrEqual(3)
    for (let k = 0; k < 5; k++) {
      for (let i = 0; i < 150; i++) bad.link.send('{"t":"reload"}')
      b.run(1)
    }
    expect(good.ended).toBeNull()
    expect(good.session!.frame().paint.hash()).toBe(b.host.session!.world.paint.hash())
  })

  it('частые входы и выходы не отдают место живого игрока боту', () => {
    const b = open(1)
    for (let i = 0; i < 120; i++) b.join().room.leave()
    const g = b.join('Живой')
    b.host.startMatch(3)
    b.run(4)
    expect(b.host.session!.world.actor(g.room.selfId)!.control).toBe('remote')
  })

  it('без приветствия от создателя вход прекращается', () => {
    vi.useFakeTimers()
    open()
    const [near] = memoryPair()
    const g = new Guest(near, 'Ждун')
    vi.advanceTimersByTime(12000)
    expect(g.ended).toBe('lost')
    vi.useRealTimers()
  })

  it('поток мусора отключает гостя, а не ломает комнату', () => {
    const b = open()
    const g = b.join()
    for (let i = 0; i < 60; i++) g.link.send('{"t":"взлом"}')
    expect(b.host.members).toHaveLength(1)
  })
})
