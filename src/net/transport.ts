/** Канал к одному собеседнику. Порядок и доставка гарантированы. */
export interface Link {
  send(data: string): void
  close(): void
  /** Очередь на отправку забита: снимки можно пропустить. */
  readonly congested: boolean
  onMessage: ((data: unknown) => void) | null
  /** lost — связь пропала, а не закрыта собеседником. */
  onClose: ((lost: boolean) => void) | null
}

export type NetFailure = 'not-found' | 'network' | 'timeout' | 'unsupported' | 'unknown'

export class NetError extends Error {
  readonly why: NetFailure

  constructor(why: NetFailure, detail = '') {
    super(detail || why)
    this.name = 'NetError'
    this.why = why
  }
}

/** Сторона создателя: принимает входящие соединения. */
export interface HostTransport {
  readonly code: string
  onLink: ((link: Link) => void) | null
  close(): void
}

/** Пара каналов в памяти: ими тесты заменяют настоящую сеть. */
export const memoryPair = (): readonly [Link, Link] => {
  const make = (): Link & { peer: Link | null; open: boolean } => ({
    peer: null,
    open: true,
    congested: false,
    onMessage: null,
    onClose: null,
    send(data) {
      if (this.open) this.peer?.onMessage?.(data)
    },
    close() {
      if (!this.open) return
      this.open = false
      this.peer?.close()
      this.onClose?.(false)
    },
  })
  const a = make()
  const b = make()
  a.peer = b
  b.peer = a
  return [a, b]
}
