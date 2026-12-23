import { describe, expect, it } from 'vitest'
import type { GameEvent } from '../src/core/events'
import { createRng } from '../src/core/rng'
import { bytesToText, textToBytes } from '../src/net/base64'
import { eventFromWire, eventToWire } from '../src/net/eventCodec'
import { cleanName } from '../src/net/names'
import type { ClientMessage, HostMessage } from '../src/net/protocol'
import { MAX_CLIENT_MESSAGE, decodeClient, decodeHost, encodeClient, encodeHost } from '../src/net/protocol'

const report = {
  epoch: 2, pos: { x: 1.234, y: 0, z: -3.5 }, vel: { x: 1, y: 0, z: 2 }, yaw: 0.5, pitch: -0.2, form: 'slime' as const, climb: 12, weapon: 1 as const,
}
const shot = { seq: 9, weapon: 2 as const, origin: { x: 1, y: 1.45, z: 2 }, dir: { x: 0, y: 0.6, z: -0.8 }, spread: 0.0123 }
const snap = {
  time: 12.5, phase: 'playing' as const, phaseLeft: 100, points: { lime: 12.4, berry: 0, holder: 1 as const },
  actors: [{
    id: 1, pos: { x: 1, y: 2, z: 3 }, yaw: 1, pitch: 0.5, form: 'human' as const, climb: -1, weapon: 0 as const, alive: true, grounded: true,
    shielded: false, submerged: false, hp: 80, epoch: 3, respawnLeft: 0, kills: 2, deaths: 1, painted: 500,
  }],
}

describe('сообщения гостя', () => {
  it.each<ClientMessage>([
    { t: 'hello', version: 1, name: 'Вася' },
    { t: 'state', report },
    { t: 'shot', shot, viewTime: 4.5 },
    { t: 'swap' }, { t: 'reload' }, { t: 'resync' }, { t: 'bye' },
  ])('проходят туда и обратно: $t', (m) => {
    expect(decodeClient(encodeClient(m))).toEqual(m)
  })

  it.each([
    ['не строка', { t: 'swap' }],
    ['не JSON', '{oops'],
    ['массив', '[1]'],
    ['неизвестный вид', '{"t":"admin"}'],
    ['слишком длинное', JSON.stringify({ t: 'hello', version: 1, name: 'я'.repeat(MAX_CLIENT_MESSAGE) })],
    ['NaN в позиции', encodeClient({ t: 'state', report: { ...report, pos: { x: NaN, y: 0, z: 0 } } })],
    ['позиция за миром', encodeClient({ t: 'state', report: { ...report, pos: { x: 1e9, y: 0, z: 0 } } })],
    ['чужое оружие', encodeClient({ t: 'shot', shot: { ...shot, weapon: 7 as 0 }, viewTime: 1 })],
    ['направление не единичное', encodeClient({ t: 'shot', shot: { ...shot, dir: { x: 0.1, y: 0, z: 0 } }, viewTime: 1 })],
    ['нет полей', '{"t":"state"}'],
  ])('отбрасывает: %s', (_, data) => {
    expect(decodeClient(data)).toBeNull()
  })
})

describe('сообщения создателя', () => {
  it.each<HostMessage>([
    { t: 'welcome', id: 4 },
    { t: 'deny', why: 'full' },
    { t: 'lobby', members: [{ id: 1, name: 'А', team: 1 }], map: 'cake', mode: 'throne', teamSize: 2, difficulty: 'hard' },
    { t: 'start', rules: { map: 'fridge', mode: 'brawl', goal: 22 }, snap, roster: [{ id: 1, name: 'А', team: 2, bot: true }] },
    { t: 'roster', roster: [] },
    { t: 'paint', index: 0, count: 2, data: 'AAAA' },
    { t: 'check', hash: 0xffffffff },
    { t: 'snap', snap },
    { t: 'events', list: [{ k: 'spawn', id: 3 }] },
    { t: 'stop' }, { t: 'bye' },
  ])('проходят туда и обратно: $t', (m) => {
    expect(decodeHost(encodeHost(m))).toEqual(m)
  })

  it('незнакомые карта, режим и хозяин трона не принимаются', () => {
    const start = (rules: object) => JSON.stringify({ ...JSON.parse(encodeHost({ t: 'start', rules: { map: 'tray', mode: 'paint', goal: 0 }, snap, roster: [] })), rules })
    expect(decodeHost(start({ map: 'cake', mode: 'brawl', goal: 10 }))).not.toBeNull()
    for (const bad of [{}, { map: 'constructor', mode: 'paint', goal: 0 }, { map: 'tray', mode: 'zzz', goal: 0 }, { map: 'tray', mode: 'brawl', goal: -1 }, { map: 'tray', mode: 'brawl', goal: 1.5 }]) {
      expect(decodeHost(start(bad))).toBeNull()
    }
    const lobby = { t: 'lobby', members: [], map: 'tray', mode: 'paint', teamSize: 1, difficulty: 'easy' }
    expect(decodeHost(JSON.stringify(lobby))).not.toBeNull()
    expect(decodeHost(JSON.stringify({ ...lobby, map: 'dust2' }))).toBeNull()
    expect(decodeHost(JSON.stringify({ ...lobby, mode: undefined }))).toBeNull()
    for (const points of [{ lime: 1, berry: 1, holder: 3 as 1 }, { lime: -1, berry: 0, holder: 0 as const }, { lime: NaN, berry: 0, holder: 0 as const }]) {
      expect(decodeHost(encodeHost({ t: 'snap', snap: { ...snap, points } }))).toBeNull()
    }
  })

  it('испорченный игрок портит весь снимок', () => {
    const bad = { ...snap, actors: [{ ...snap.actors[0]!, hp: Infinity }] }
    expect(decodeHost(encodeHost({ t: 'snap', snap: bad }))).toBeNull()
    expect(decodeHost('{"t":"lobby","members":[{"id":1,"name":"","team":1}],"map":"tray","mode":"paint","teamSize":1,"difficulty":"easy"}')).toBeNull()
    expect(decodeHost('{"t":"paint","index":5,"count":2,"data":"AA"}')).toBeNull()
  })
})

describe('события', () => {
  const all: readonly GameEvent[] = [
    { k: 'shot', id: 1, weapon: 1, origin: { x: 1, y: 2, z: 3 }, ends: [{ point: { x: 4, y: 5, z: 6 }, normal: { x: 0, y: 1, z: 0 }, kind: 1 }] },
    { k: 'paint', stamps: [{ x: 10, y: -3, z: 700, r: 20, seed: 65535, team: 2 }] },
    { k: 'hit', by: 1, to: 2, amount: 33, head: true },
    { k: 'kill', by: 1, to: 2, weapon: 2, head: false },
    { k: 'spawn', id: 5 }, { k: 'move', id: 5, what: 'eject' }, { k: 'reload', id: 5 }, { k: 'phase', phase: 'ended' },
  ]

  it('кодируются без потерь', () => {
    for (const e of all) expect(eventFromWire(JSON.parse(JSON.stringify(eventToWire(e))))).toEqual(e)
  })

  it('бомба из клякс не принимается', () => {
    const stamps = Array.from({ length: 250 }, () => ({ x: 0, y: 0, z: 0, r: 60, seed: 0, team: 1 as const }))
    const bomb: HostMessage = { t: 'events', list: [1, 2, 3].map(() => ({ k: 'paint' as const, stamps })) }
    expect(decodeHost(encodeHost(bomb))).toBeNull()
    expect(decodeHost(encodeHost({ t: 'events', list: [{ k: 'paint', stamps }] }))).not.toBeNull()
  })

  it('отвергают мусор', () => {
    const junk = [null, 5, [], ['z', 1], ['p', [[1, 2, 3]]], ['p', [[0, 0, 0, 9999, 1, 1]]], ['p', [[0, 0, 0, 5, 1, 3]]], ['h', 1, 2, -5, 0], ['f', 9], ['m', 1, 77], ['s', 1, 0, [0, 0], []]]
    for (const j of junk) expect(eventFromWire(j)).toBeNull()
  })
})

describe('случайная порча', () => {
  it('никакая строка не роняет разбор', () => {
    const rng = createRng(3)
    const samples = [encodeClient({ t: 'state', report }), encodeClient({ t: 'shot', shot, viewTime: 1 }), encodeHost({ t: 'snap', snap }), encodeHost({ t: 'start', rules: { map: 'tray', mode: 'paint', goal: 0 }, snap, roster: [] })]
    for (let i = 0; i < 3000; i++) {
      const s = [...samples[i % samples.length]!]
      for (let k = 0; k < 3; k++) s[Math.floor(rng() * s.length)] = String.fromCharCode(32 + Math.floor(rng() * 90))
      expect(() => (decodeClient(s.join('')), decodeHost(s.join('')))).not.toThrow()
    }
  })
})

describe('имена и байты', () => {
  it('имя очищается от невидимых символов и обрезается', () => {
    expect(cleanName('  Вася \u202e\u0000 Пупкин ')).toBe('Вася Пупкин')
    expect(cleanName('я'.repeat(50))).toHaveLength(16)
    expect(cleanName(42)).toBe('')
  })

  it('байты переживают перевод в текст', () => {
    const b = Uint8Array.from({ length: 10000 }, (_, i) => i % 256)
    expect(textToBytes(bytesToText(b))).toEqual(b)
    expect(textToBytes('!!!')).toBeNull()
  })
})
