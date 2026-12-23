import type { ActorView } from '../app/frame'
import type { Team } from '../core/config'
import { TEAMS } from '../core/config'
import { MODE_IDS } from '../core/mode'
import type { MatchScore } from '../core/mode'
import type { MatchResult } from '../core/world'
import { NAME_LIMIT } from '../net/names'
import { TEAM_HEX, TEAM_NAME } from '../render/palette'
import { h } from './dom'
import { logo } from './logo'
import { MODE_NAME, modeRule, scoreText, verdict } from './names'
import type { MatchChoice } from './picker'
import { matchPicker, matchSummary } from './picker'
import type { Settings } from './settings'

type Act = () => void

const button = (text: string, act: Act, kind = ''): HTMLButtonElement =>
  h('button', { class: `btn ${kind}`, text, type: 'button', on: { click: act } })

export type Change = (patch: Partial<Settings>) => void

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
    h('p', { class: 'lead', text: 'Желейный шутер на кухне. Три карты, три режима и очень много краски.' }),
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
    h('div', { class: 'column wide' }, [
      h('h1', { text: 'Матч с ботами' }),
      matchPicker(s, change),
      h('div', { class: 'row' }, [button('В бой', start, 'main'), button('Назад', back)]),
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
    h('dl', { class: 'modes' }, MODE_IDS.flatMap((id) => [h('dt', { text: MODE_NAME[id] }), h('dd', { text: modeRule(id) })])),
    h('dl', { class: 'keys' }, KEYS.flatMap(([k, v]) => [h('dt', {}, [h('kbd', { text: k })]), h('dd', { text: v })])),
    h('p', { text: 'В слизи вы быстрее, пули не попадают, а патроны и здоровье пополняются, можно даже ползти по своим закрашенным стенам. Стрелять нельзя, и на выходе вас 0,3 секунды могут подловить. На чужой краске вы вязнете.' }),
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

export interface LobbyView extends MatchChoice {
  readonly players: readonly LobbyPlayer[]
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

export const lobbyScreen = (v: LobbyView, a: LobbyActions): HTMLElement => {
  const el = panel('Комната', [
    h('p', {}, ['Отправьте друзьям ссылку или код ', h('span', { class: 'code', text: v.code }), '. Войти можно и посреди матча.']),
    copyRow(v.link),
    h('div', { class: 'teams' }, TEAMS.map((t) => teamColumn(v, t))),
    v.isHost ? matchPicker(v, a.change) : matchSummary(v),
    v.isHost ? null : h('p', { text: 'Ждём, когда создатель комнаты начнёт матч.', attrs: { role: 'status' } }),
    h('div', { class: 'row' }, [
      v.isHost ? button('Начать матч', a.start, 'main') : null,
      button('Сменить команду', a.swap),
      button('Выйти', a.leave),
    ].filter((b): b is HTMLButtonElement => b !== null)),
  ], true)
  // По этой метке экран узнаёт сам себя при перерисовке и не сбрасывает фокус и прокрутку.
  el.dataset['screen'] = 'lobby'
  return el
}

const duelBar = (s: MatchScore): HTMLElement => {
  const lime = h('div', { class: 'lime' }, [h('span', { text: scoreText(s.mode, s.lime) })])
  const berry = h('div', { class: 'berry' }, [h('span', { text: scoreText(s.mode, s.berry) })])
  // Без цели полоса — весь пол, с целью каждой команде достаётся половина.
  const full = s.goal > 0 ? 50 / s.goal : 100
  // Полоса растёт после появления экрана: интрига до последней секунды.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    lime.style.width = `${Math.max(14, s.lime * full)}%`
    berry.style.width = `${Math.max(14, s.berry * full)}%`
  }))
  return h('div', { class: 'duel' }, [lime, berry])
}

const scoreTable = (actors: readonly ActorView[], cells: number, byKills: boolean): HTMLElement => {
  const best = (a: ActorView) => (byKills ? a.stats.kills * 1e9 : 0) + a.stats.painted
  const rows = [...actors].sort((a, b) => best(b) - best(a))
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
  const box = panel('', [
    h('div', { class: 'result', text: title }),
    h('p', { text: verdict(r.score, r.winner) }),
    duelBar(r.score),
    scoreTable(actors, cellArea, r.score.mode === 'brawl'),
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
