import type { DataConnection, PeerError } from 'peerjs'
import { Peer } from 'peerjs'
import type { HostTransport, Link, NetFailure } from './transport'
import { NetError } from './transport'

const PREFIX = 'slime-strike-v1-'
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const CODE_LENGTH = 6
const OPEN_TIMEOUT = 15000
const JOIN_TIMEOUT = 20000
const CONGESTED_BYTES = 64 * 1024
const CODE_TRIES = 4

const makeCode = (): string =>
  [...crypto.getRandomValues(new Uint8Array(CODE_LENGTH))].map((b) => ALPHABET[b % ALPHABET.length]).join('')

/** Достаёт код из ссылки или ввода. Пустая строка — кода нет. */
export const readCode = (text: string): string => {
  const tail = /room=([A-Za-z0-9]+)/.exec(text)?.[1] ?? text
  const code = tail.trim().toUpperCase()
  return code.length === CODE_LENGTH && [...code].every((c) => ALPHABET.includes(c)) ? code : ''
}

const REASONS: Readonly<Record<string, NetFailure>> = {
  'peer-unavailable': 'not-found',
  'browser-incompatible': 'unsupported',
  network: 'network',
  'server-error': 'network',
  'socket-error': 'network',
  'socket-closed': 'network',
  disconnected: 'network',
  webrtc: 'network',
}

const toNetError = (e: { readonly type?: string; readonly message?: string }): NetError =>
  new NetError(REASONS[e.type ?? ''] ?? 'unknown', e.message)

const wrap = (conn: DataConnection): Link => {
  let closed = false
  const link: Link = {
    onMessage: null,
    onClose: null,
    get congested() {
      return (conn.dataChannel?.bufferedAmount ?? 0) > CONGESTED_BYTES
    },
    send(data) {
      if (!closed && conn.open) void conn.send(data)
    },
    close() {
      // Даём прощальному сообщению уйти и только потом рвём канал.
      window.setTimeout(() => conn.close(), 150)
    },
  }
  const finish = (lost: boolean): void => {
    if (closed) return
    closed = true
    link.onClose?.(lost)
  }
  conn.on('data', (d) => link.onMessage?.(d))
  conn.on('close', () => finish(false))
  conn.on('error', () => finish(true))
  conn.on('iceStateChanged', (s) => s === 'failed' && finish(true))
  return link
}

/** Ждёт подключения к серверу комнат или понятной ошибки. */
const openPeer = (id: string | null): Promise<Peer> =>
  new Promise((resolve, reject) => {
    const peer = id ? new Peer(id, { debug: 0 }) : new Peer({ debug: 0 })
    const timer = window.setTimeout(() => {
      peer.destroy()
      reject(new NetError('timeout'))
    }, OPEN_TIMEOUT)
    const onFail = (e: PeerError<string>): void => {
      window.clearTimeout(timer)
      peer.destroy()
      reject(e.type === 'unavailable-id' ? e : toNetError(e))
    }
    peer.once('error', onFail)
    peer.once('open', () => {
      window.clearTimeout(timer)
      // Дальше сбой сервера комнат не должен рвать уже открытые соединения с игроками.
      peer.off('error', onFail)
      resolve(peer)
    })
  })

export const openRoom = async (): Promise<HostTransport> => {
  let peer: Peer | null = null
  let code = ''
  for (let i = 0; i < CODE_TRIES && !peer; i++) {
    code = makeCode()
    try {
      peer = await openPeer(PREFIX + code)
    } catch (error) {
      if (error instanceof NetError) throw error
      // Код уже занят другой комнатой: берём следующий.
    }
  }
  if (!peer) throw new NetError('unknown', 'Не удалось подобрать код комнаты')
  const room: HostTransport = { code, onLink: null, close: () => peer.destroy() }
  peer.on('connection', (conn) => {
    // Формат выбирает звонящий. Пускаем только простой текст: остальные PeerJS разбирает сам, минуя наши проверки.
    if (conn.serialization !== 'raw') return conn.close()
    conn.once('open', () => room.onLink?.(wrap(conn)))
  })
  // Сервер комнат нужен только для входа новых игроков: теряем связь — пробуем вернуться, матч не прерываем.
  peer.on('disconnected', () => window.setTimeout(() => !peer.destroyed && peer.reconnect(), 2000))
  peer.on('error', () => undefined)
  return room
}

export const joinRoom = async (code: string): Promise<Link> => {
  const peer = await openPeer(null)
  // Гость звонит сам, входящие звонки ему не нужны.
  peer.on('connection', (c) => c.close())
  return new Promise((resolve, reject) => {
    const fail = (e: NetError): void => {
      window.clearTimeout(timer)
      peer.destroy()
      reject(e)
    }
    const timer = window.setTimeout(() => fail(new NetError('timeout')), JOIN_TIMEOUT)
    const conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'raw' })
    let opened = false
    peer.on('error', (e) => !opened && fail(toNetError(e)))
    conn.once('open', () => {
      opened = true
      window.clearTimeout(timer)
      const link = wrap(conn)
      const close = link.close.bind(link)
      link.close = () => {
        close()
        window.setTimeout(() => peer.destroy(), 400)
      }
      resolve(link)
    })
  })
}
