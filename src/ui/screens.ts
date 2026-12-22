import type { ActorView } from '../app/frame'
import type { Difficulty } from '../core/bot'
import type { Team } from '../core/config'
import { TEAMS } from '../core/config'
import type { Coverage } from '../core/paint'
import type { MatchResult } from '../core/world'
import { NAME_LIMIT } from '../net/names'
import { TEAM_HEX, TEAM_NAME } from '../render/palette'
import { h, percent } from './dom'
import { logo } from './logo'
import type { Settings } from './settings'

type Act = () => void

const button = (text: string, act: Act, kind = ''): HTMLButtonElement =>
  h('button', { class: `btn ${kind}`, text, type: 'button', on: { click: act } })

const segment = <T extends string | number>(
  options: readonly (readonly [T, string])[],
  value: T,
  label: string,
  change: (v: T) => void,
  disabled = false,
): HTMLElement => {
  const box = h('div', { class: 'seg', attrs: { role: 'group', 'aria-label': label } })
  const mark = (v: T) => [...box.children].forEach((b, i) => b.setAttribute('aria-pressed', String(options[i]![0] === v)))
  for (const [v, text] of options) {
    box.append(h('button', { text, type: 'button', disabled, on: { click: () => (mark(v), change(v)) } }))
  }
  mark(value)
  return box
}

const SIZES = [[1, '1 на 1'], [2, '2 на 2'], [3, '3 на 3']] as const
const LEVELS: readonly (readonly [Difficulty, string])[] = [['easy', 'Сонные'], ['normal', 'Бодрые'], ['hard', 'Злые']]

export type Change = (patch: Partial<Settings>) => void

const matchFields = (s: Settings, change: Change): readonly HTMLElement[] => [
  h('div', { class: 'field' }, ['Размер команд', segment(SIZES, s.teamSize as 1 | 2 | 3, 'Размер команд', (teamSize) => change({ teamSize }))]),
  h('div', { class: 'field' }, ['Боты', segment(LEVELS, s.difficulty, 'Сложность ботов', (difficulty) => change({ difficulty }))]),
]

const nameField = (s: Settings, change: Change): HTMLElement =>
  h('label', { class: 'field' }, [
    'Ваше имя',
    h('input', {
      attrs: { value: s.name, maxlength: String(NAME_LIMIT), autocomplete: 'off', spellcheck: 'false' },
      on: { input: (e) => change({ name: (e.target as HTMLInputElement).value }) },
    }),
  ])

export interface MenuActions {
  readonly solo: Act
  readonly create: Act
  readonly join: Act
  readonly settings: Act
  readonly help: Act
  readonly change: Change
}

export const mainMenu = (s: Settings, a: MenuActions): HTMLElement =>
  h('main', { class: 'screen menu' }, [
    logo(),
    h('p', { class: 'lead', text: 'Желейный шутер на кухонном столе. Закрасьте больше пола, чем соперники, за три минуты.' }),
    h('div', { class: 'column' }, [
      nameField(s, a.change),
      button('Играть с ботами', a.solo, 'main'),
      button('Создать комнату', a.create),
      button('Войти в комнату', a.join),
      h('div', { class: 'row' }, [button('Настройки', a.settings, 'small'), button('Как играть', a.help, 'small')]),
    ]),
  ])

export const soloScreen = (s: Settings, change: Change, start: Act, back: Act): HTMLElement =>
  h('main', { class: 'screen menu' }, [
    logo(),
    h('div', { class: 'column' }, [
      ...matchFields(s, change),
      button('В бой', start, 'main'),
      button('Назад', back, 'small'),
    ]),
  ])

const panel = (title: string, children: readonly (Node | null)[], wide = false): HTMLElement =>
  h('main', { class: 'screen center' }, [h('section', { class: `panel${wide ? ' wide' : ''}` }, [h('h2', { text: title }), ...children])])

const slider = (
  label: string,
  value: number,
  [min, max, step]: readonly [number, number, number],
  show: (v: number) => string,
  change: (v: number) => void,
): HTMLElement => {
  const out = h('output', { text: show(value) })
  const input = h('input', { type: 'range', attrs: { min: String(min), max: String(max), step: String(step) } })
  input.value = String(value)
  input.addEventListener('input', () => {
    out.textContent = show(Number(input.value))
    change(Number(input.value))
  })
  return h('label', { class: 'field' }, [h('span', {}, [label, out]), input])
}

const asPercent = (v: number): string => `${Math.round(v * 100)}%`

export const settingsScreen = (s: Settings, change: Change, back: Act): HTMLElement =>
  panel('Настройки', [
    slider('Чувствительность мыши', s.sensitivity, [0.1, 4, 0.05], (v) => v.toFixed(2).replace('.', ','), (sensitivity) => change({ sensitivity })),
    slider('Звуки', s.sound, [0, 1, 0.05], asPercent, (sound) => change({ sound })),
    slider('Музыка', s.music, [0, 1, 0.05], asPercent, (music) => change({ music })),
    button('Готово', back, 'main'),
  ])

const KEYS: readonly (readonly [string, string])[] = [
  ['W A S D', 'идти'],
  ['Пробел', 'прыжок'],
  ['Мышь', 'целиться, левая кнопка — огонь'],
  ['1 2 3', 'автомат, дробовик, снайперка'],
  ['R', 'перезарядка'],
  ['Shift', 'нырнуть слизью в свою краску'],
  ['Esc', 'пауза'],
]

export const helpScreen = (back: Act): HTMLElement =>
  panel('Как играть', [
    h('p', { text: 'Побеждает команда, которая за три минуты закрасит больше пола. Стены в счёт не идут, но по своим закрашенным стенам можно ползать.' }),
    h('dl', { class: 'keys' }, KEYS.flatMap(([k, v]) => [h('dt', {}, [h('kbd', { text: k })]), h('dd', { text: v })])),
    h('p', { text: 'В слизи вы быстрее, пули не попадают, а патроны и здоровье пополняются. Стрелять нельзя, и на выходе вас 0,3 секунды могут подловить. На чужой краске вы вязнете.' }),
    button('Понятно', back, 'main'),
  ])

export const joinScreen = (code: string, s: Settings, change: Change, join: (code: string) => void, back: Act): HTMLElement => {
  const input = h('input', { attrs: { placeholder: 'Например, K7PMXQ', autocomplete: 'off', spellcheck: 'false', maxlength: '200' } })
  input.value = code
  const go = () => join(input.value)
  input.addEventListener('keydown', (e) => e.key === 'Enter' && go())
  return panel(code ? 'Вас зовут в комнату' : 'Войти в комнату', [
    nameField(s, change),
    h('label', { class: 'field' }, ['Код или ссылка', input]),
    h('div', { class: 'row' }, [button('Войти', go, 'main'), button('Назад', back)]),
  ])
}

export const pauseScreen = (online: boolean, resume: Act, settings: Act, leave: Act): HTMLElement =>
  panel('Пауза', [
    online ? h('p', { text: 'Матч по сети продолжается: вас могут закрасить, пока вы думаете.' }) : null,
    button('Продолжить', resume, 'main'),
    button('Настройки', settings),
    button('Выйти в меню', leave),
  ])

/** Матч уже идёт, но мышь ещё не захвачена. */
export const readyScreen = (go: Act): HTMLElement =>
  panel('Матч начался', [h('p', { text: 'Нажмите кнопку, чтобы управлять желейкой мышью.' }), button('В бой', go, 'main')])

export const messageScreen = (title: string, text: string, act: string, done: Act): HTMLElement =>
  panel(title, [h('p', { text }), button(act, done, 'main')])

export const waitScreen = (title: string, text: string, cancel: Act): HTMLElement =>
  panel(title, [h('p', { text, attrs: { role: 'status' } }), button('Отмена', cancel)])

export interface LobbyPlayer {
  readonly id: number
  readonly name: string
  readonly team: Team
}

export interface LobbyView {
  readonly players: readonly LobbyPlayer[]
  readonly teamSize: number
  readonly difficulty: Difficulty
  readonly selfId: number
  readonly hostId: number
  readonly code: string
  readonly link: string
  readonly isHost: boolean
}

export interface LobbyActions {
  readonly start: Act
  readonly leave: Act
  readonly swap: Act
  readonly change: Change
}

const teamColumn = (v: LobbyView, team: Team): HTMLElement => {
  const members = v.players.filter((p) => p.team === team)
  const items = members.map((p) =>
    // Пометки — отдельные элементы: именем их не подделать.
    h('li', {}, [p.name, p.id === v.hostId && h('small', { text: 'создатель' }), p.id === v.selfId && h('small', { text: 'вы' })]),
  )
  const empty = Math.max(0, v.teamSize - members.length)
  for (let i = 0; i < empty; i++) items.push(h('li', { class: 'empty', text: 'бот, пока место свободно' }))
  return h('div', { class: 'team', attrs: { style: `--c:${TEAM_HEX[team]}` } }, [h('h3', { text: TEAM_NAME[team] }), h('ul', {}, items)])
}

const copyRow = (link: string): HTMLElement => {
  const input = h('input', { attrs: { readonly: '', value: link, 'aria-label': 'Ссылка на комнату' } })
  const copy = button('Скопировать', () => {
    input.select()
    navigator.clipboard.writeText(link).then(
      () => (copy.textContent = 'Скопировано'),
      () => (copy.textContent = 'Нажмите Ctrl+C'),
    )
  }, 'small')
  return h('div', { class: 'link' }, [input, copy])
}

export const lobbyScreen = (v: LobbyView, a: LobbyActions): HTMLElement =>
  panel('Комната', [
    h('p', {}, ['Отправьте друзьям ссылку или код ', h('span', { class: 'code', text: v.code }), '. Войти можно и посреди матча.']),
    copyRow(v.link),
    h('div', { class: 'teams' }, TEAMS.map((t) => teamColumn(v, t))),
    ...(v.isHost ? matchFields({ teamSize: v.teamSize, difficulty: v.difficulty } as Settings, a.change) : []),
    v.isHost ? null : h('p', { text: 'Ждём, когда создатель комнаты начнёт матч.', attrs: { role: 'status' } }),
    h('div', { class: 'row' }, [
      v.isHost ? button('Начать матч', a.start, 'main') : null,
      button('Сменить команду', a.swap),
      button('Выйти', a.leave),
    ].filter((b): b is HTMLButtonElement => b !== null)),
  ], true)

const duelBar = (c: Coverage): HTMLElement => {
  const lime = h('div', { class: 'lime' }, [h('span', { text: percent(c.lime) })])
  const berry = h('div', { class: 'berry' }, [h('span', { text: percent(c.berry) })])
  // Полоса растёт после появления экрана: интрига до последней секунды.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    lime.style.width = `${Math.max(14, c.lime * 100)}%`
    berry.style.width = `${Math.max(14, c.berry * 100)}%`
  }))
  return h('div', { class: 'duel' }, [lime, berry])
}

const scoreTable = (actors: readonly ActorView[], cells: number): HTMLElement => {
  const rows = [...actors].sort((a, b) => b.stats.painted - a.stats.painted)
  return h('table', {}, [
    h('thead', {}, [h('tr', {}, ['Желейка', 'Закрашено', 'Выбил', 'Лопнул'].map((t) => h('th', { text: t })))]),
    h('tbody', {}, rows.map((a) =>
      h('tr', { class: a.isSelf ? 'me' : '' }, [
        h('td', {}, [h('i', { class: 'dot', attrs: { style: `--c:${TEAM_HEX[a.team]}` } }), a.name]),
        h('td', { text: `${Math.round(a.stats.painted * cells)} м²` }),
        h('td', { text: String(a.stats.kills) }),
        h('td', { text: String(a.stats.deaths) }),
      ]),
    )),
  ])
}

export interface ResultActions {
  readonly again: Act | null
  /** Вернуть всех в лобби: только для создателя комнаты. */
  readonly lobby: Act | null
  readonly leave: Act
}

export const resultScreen = (r: MatchResult, team: Team, actors: readonly ActorView[], cellArea: number, a: ResultActions): HTMLElement => {
  const title = r.winner === 0 ? 'Ничья!' : r.winner === team ? 'Победа!' : 'Поражение'
  const line = r.winner === 0 ? 'Команды закрасили поровну.' : `Команда «${TEAM_NAME[r.winner]}» закрасила больше пола.`
  const box = panel('', [
    h('div', { class: 'result', text: title }),
    h('p', { text: line }),
    duelBar(r.coverage),
    scoreTable(actors, cellArea),
    a.again ? null : h('p', { class: 'hint', text: 'Создатель комнаты может начать новый матч.' }),
    h('div', { class: 'row' }, [
      ...(a.again ? [button('Ещё матч', a.again, 'main')] : []),
      ...(a.lobby ? [button('В комнату', a.lobby)] : []),
      button('Выйти в меню', a.leave),
    ]),
  ], true)
  box.querySelector('h2')?.remove()
  return box
}
