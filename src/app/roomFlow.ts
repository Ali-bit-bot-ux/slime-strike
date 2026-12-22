import { HOST_ID } from './hostSession'
import type { Session } from './session'
import type { ClientLobby, EndReason } from '../net/clientRoom'
import { ClientRoom } from '../net/clientRoom'
import { HostRoom } from '../net/hostRoom'
import { joinRoom, openRoom, readCode } from '../net/peerTransport'
import { NetError } from '../net/transport'
import { ENDINGS, FAILURES } from '../ui/messages'
import type { Note } from '../ui/messages'
import { joinScreen, lobbyScreen, messageScreen, waitScreen } from '../ui/screens'
import type { Settings } from '../ui/settings'

/** Что комнате нужно от главного экрана. */
export interface Stage {
  readonly settings: Settings
  change(patch: Partial<Settings>): void
  show(screen: HTMLElement): void
  showMenu(): void
  enterMatch(session: Session): void
  /** Закрыть матч и вернуть фон меню, экран выберет комната. */
  closeMatch(): void
  readonly inMatch: boolean
}

const REDRAW_DELAY = 120

const roomLink = (code: string): string => `${location.href.split('#')[0]}#room=${code}`

/** Код из ссылки-приглашения, если игру открыли по ней. */
export const invitedCode = (): string => readCode(location.hash)

const forgetInvite = (): void => {
  if (location.hash) history.replaceState(null, '', location.href.split('#')[0])
}

/** Всё, что связано с комнатой: создание, вход, лобби, разрывы. */
export class RoomFlow {
  private host: HostRoom | null = null
  private client: ClientRoom | null = null
  private clientLobby: ClientLobby | null = null
  private code = ''
  /** Номер попытки: ответ отменённого подключения игнорируем. */
  private attempt = 0
  private redraw = 0
  private readonly stage: Stage

  constructor(stage: Stage) {
    this.stage = stage
    // Прощаемся при закрытии вкладки. Ссылку в адресе не трогаем: обновивший страницу гость войдёт снова.
    window.addEventListener('pagehide', () => {
      this.host?.close()
      this.client?.leave()
    })
  }

  get active(): boolean {
    return this.host !== null || this.client !== null
  }

  get isHost(): boolean {
    return this.host !== null
  }

  readonly create = (): void => {
    const id = ++this.attempt
    this.stage.show(waitScreen('Создаём комнату', 'Получаем код у сервера комнат…', this.cancel))
    openRoom().then(
      (transport) => {
        if (id !== this.attempt) return transport.close()
        const { name, teamSize, difficulty } = this.stage.settings
        this.code = transport.code
        this.host = new HostRoom(transport, name, { teamSize, difficulty })
        this.host.onChange = () => this.refreshLobby()
        this.showLobby()
      },
      (e: unknown) => id === this.attempt && this.fail(e),
    )
  }

  readonly askCode = (code = ''): void => {
    this.stage.show(joinScreen(code, this.stage.settings, (p) => this.stage.change(p), this.join, this.toMenu))
  }

  private readonly join = (text: string): void => {
    const code = readCode(text)
    if (!code) {
      this.note({ title: 'Это не похоже на код', text: 'Код комнаты — шесть латинских букв и цифр. Можно вставить и ссылку целиком.' }, () => this.askCode(text))
      return
    }
    const id = ++this.attempt
    this.code = code
    this.stage.show(waitScreen('Входим в комнату', 'Соединяемся с создателем. Обычно хватает пары секунд.', this.cancel))
    joinRoom(code).then(
      (link) => {
        if (id !== this.attempt) return link.close()
        this.client = new ClientRoom(link, this.stage.settings.name, {
          onLobby: (l) => {
            this.clientLobby = l
            this.refreshLobby()
          },
          onMatch: (s) => this.stage.enterMatch(s),
          onStop: () => {
            this.stage.closeMatch()
            this.showLobby()
          },
          onEnd: (why) => this.onEnd(why),
        })
      },
      (e: unknown) => id === this.attempt && this.fail(e),
    )
  }

  private readonly cancel = (): void => {
    this.leave()
    this.toMenu()
  }

  private readonly toMenu = (): void => {
    forgetInvite()
    this.stage.showMenu()
  }

  private fail(e: unknown): void {
    this.note(FAILURES[e instanceof NetError ? e.why : 'unknown'], this.toMenu)
  }

  private onEnd(why: EndReason): void {
    this.client = null
    this.clientLobby = null
    this.stage.closeMatch()
    this.note(ENDINGS[why], this.toMenu)
  }

  private note(n: Note, next: () => void): void {
    this.stage.show(messageScreen(n.title, n.text, 'Понятно', next))
  }

  // ---------- Лобби ----------

  /** Частые изменения собираем в одну перерисовку: иначе кнопка исчезала бы прямо под курсором. */
  private refreshLobby(): void {
    if (this.redraw) return
    this.redraw = window.setTimeout(() => {
      this.redraw = 0
      if (!this.stage.inMatch && this.active) this.showLobby()
    }, REDRAW_DELAY)
  }

  private showLobby(): void {
    const host = this.host
    const lobby: ClientLobby | null = host ? { members: host.members, ...host.settings } : this.clientLobby
    if (!lobby) return
    this.stage.show(
      lobbyScreen(
        {
          players: lobby.members,
          teamSize: lobby.teamSize,
          difficulty: lobby.difficulty,
          selfId: host ? HOST_ID : (this.client?.selfId ?? -1),
          hostId: HOST_ID,
          code: this.code,
          link: roomLink(this.code),
          isHost: host !== null,
        },
        {
          start: this.start,
          leave: () => {
            this.leave()
            this.toMenu()
          },
          swap: () => (host ? host.swap(HOST_ID) : this.client?.swap()),
          change: (p) => {
            this.stage.change(p)
            host?.configure({ ...(p.teamSize ? { teamSize: p.teamSize } : {}), ...(p.difficulty ? { difficulty: p.difficulty } : {}) })
          },
        },
      ),
    )
  }

  /** Начинает матч или реванш. Только для создателя. */
  readonly start = (): void => {
    if (this.host) this.stage.enterMatch(this.host.startMatch(Math.floor(Math.random() * 1e6) + 1, devDuration()))
  }

  /** Создатель возвращает всех в лобби. */
  readonly backToLobby = (): void => {
    this.stage.closeMatch()
    this.host?.stopMatch()
    this.showLobby()
  }

  leave(): void {
    this.attempt++
    this.host?.close()
    this.client?.leave()
    this.host = null
    this.client = null
    this.clientLobby = null
    forgetInvite()
  }
}

/** Короткий матч для проверок: ?duration=20. В сборке параметр не действует. */
export const devDuration = (): number | undefined =>
  import.meta.env.DEV ? Number(new URLSearchParams(location.search).get('duration')) || undefined : undefined
