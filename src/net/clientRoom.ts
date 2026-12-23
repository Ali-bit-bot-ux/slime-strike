import { textToBytes } from './base64'
import { ClientSession } from './clientSession'
import type { ClientMessage, DenyReason, HostMessage, LobbyMember, LobbyRules, MatchRules, RosterEntry, Snapshot } from './protocol'
import { PROTOCOL, decodeHost, encodeClient } from './protocol'
import type { Link } from './transport'

/** Создатель молчит дольше этого — считаем, что он пропал. */
export const SILENCE_LIMIT = 8000
const WELCOME_LIMIT = 10000
const MAX_BAD = 40

export type EndReason = DenyReason | 'host-left' | 'lost' | 'broken'

export interface ClientLobby extends LobbyRules {
  readonly members: readonly LobbyMember[]
}

export interface ClientRoomEvents {
  readonly onLobby: (lobby: ClientLobby) => void
  readonly onMatch: (session: ClientSession) => void
  readonly onStop: () => void
  readonly onEnd: (why: EndReason) => void
}

interface Pending {
  readonly rules: MatchRules
  readonly snap: Snapshot
  readonly roster: readonly RosterEntry[]
}

/** Комната на стороне гостя. */
export class ClientRoom {
  selfId = -1
  private session: ClientSession | null = null
  private pending: Pending | null = null
  private parts: readonly string[] = []
  private readonly link: Link
  private readonly events: ClientRoomEvents
  private lastHeard = performance.now()
  private bad = 0
  private ended = false
  private readonly watch: ReturnType<typeof setInterval>

  constructor(link: Link, name: string, events: ClientRoomEvents) {
    this.link = link
    this.events = events
    link.onMessage = (data) => this.receive(data)
    link.onClose = (lost) => this.end(lost ? 'lost' : 'host-left')
    this.watch = setInterval(() => this.checkSilence(), 1000)
    this.send({ t: 'hello', version: PROTOCOL, name })
  }

  private send(m: ClientMessage): void {
    if (!this.ended) this.link.send(encodeClient(m))
  }

  /** В лобби создатель молчит законно, поэтому тишину проверяем до приветствия и в матче. */
  private checkSilence(): void {
    this.bad = Math.max(0, this.bad - 1)
    const quiet = performance.now() - this.lastHeard
    if (this.session ? quiet > SILENCE_LIMIT : this.selfId < 0 && quiet > WELCOME_LIMIT) this.end('lost')
  }

  private receive(data: unknown): void {
    if (this.ended) return
    const m = decodeHost(data)
    if (!m) {
      if (++this.bad > MAX_BAD) this.end('broken')
      return
    }
    this.lastHeard = performance.now()
    this.handle(m)
  }

  private handle(m: HostMessage): void {
    switch (m.t) {
      case 'welcome':
        this.selfId = m.id
        return
      case 'deny':
        return this.end(m.why)
      case 'bye':
        return this.end('host-left')
      case 'lobby':
        return this.events.onLobby(m)
      case 'start':
        this.session = null
        this.pending = { rules: m.rules, snap: m.snap, roster: m.roster }
        this.parts = []
        return
      case 'paint':
        return this.takePaint(m.index, m.count, m.data)
      case 'stop':
        this.session = null
        this.pending = null
        return this.events.onStop()
      default:
        return this.play(m)
    }
  }

  private play(m: HostMessage): void {
    const s = this.session
    if (!s) return
    if (m.t === 'snap') s.applySnapshot(m.snap)
    if (m.t === 'events') s.applyEvents(m.list)
    if (m.t === 'roster') s.setRoster(m.roster)
    if (m.t === 'check') s.checkPaint(m.hash)
  }

  /** Краска приходит частями по порядку. Собрали все — можно играть. */
  private takePaint(index: number, count: number, data: string): void {
    this.parts = index === 0 ? [data] : [...this.parts, data]
    if (this.parts.length !== index + 1) return this.end('broken')
    if (index + 1 < count) return
    const bytes = textToBytes(this.parts.join(''))
    this.parts = []
    if (!bytes) return this.end('broken')
    if (this.session) return this.session.loadPaint(bytes)
    if (!this.pending) return
    try {
      const { rules, snap, roster } = this.pending
      this.session = new ClientSession(this.selfId, rules, snap, roster, bytes, (msg) => this.send(msg))
    } catch {
      return this.end('broken')
    }
    this.pending = null
    this.events.onMatch(this.session)
  }

  swap(): void {
    this.send({ t: 'swap' })
  }

  leave(): void {
    if (this.ended) return
    this.send({ t: 'bye' })
    this.finish()
  }

  private end(why: EndReason): void {
    if (this.ended) return
    this.finish()
    this.events.onEnd(why)
  }

  private finish(): void {
    this.ended = true
    clearInterval(this.watch)
    this.link.close()
  }
}
