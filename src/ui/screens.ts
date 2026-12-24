import type { ActorView } from '../app/frame'
import type { Team } from '../core/config'
import { TEAMS } from '../core/config'
import { MODE_IDS } from '../core/mode'
import type { MatchScore } from '../core/mode'
import type { MatchResult } from '../core/world'
import { NAME_LIMIT } from '../net/names'
import type { Lang, Note } from '../i18n'
import { LANGS, LANG_NAME, language, t } from '../i18n'
import { TEAM_HEX } from '../render/palette'
import { decimal, h } from './dom'
import { logo } from './logo'
import { modeRule, scoreText, verdict } from './names'
import type { MatchChoice } from './picker'
import { group, matchPicker, matchSummary } from './picker'
import type { Settings } from './settings'

type Act = () => void

const button = (text: string, act: Act, kind = ''): HTMLButtonElement =>
  h('button', { class: `btn ${kind}`, text, type: 'button', on: { click: act } })

export type Change = (patch: Partial<Settings>) => void

const nameField = (s: Settings, change: Change): HTMLElement =>
  h('label', { class: 'field' }, [
    t().menu.name,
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
  readonly speak: (lang: Lang) => void
}

/** По этой метке экран узнаёт сам себя при перерисовке и не сбрасывает фокус и прокрутку. */
const marked = (screen: HTMLElement, name: string): HTMLElement => {
  screen.dataset['screen'] = name
  return screen
}

/** Кнопка другого языка подписана на нём самом. */
const otherLanguage = (speak: (lang: Lang) => void): HTMLElement => {
  const next = LANGS.find((l) => l !== language())!
  const el = button(LANG_NAME[next], () => speak(next), 'small')
  el.lang = next
  return el
}

export const mainMenu = (s: Settings, a: MenuActions): HTMLElement =>
  marked(h('main', { class: 'screen menu' }, [
    logo(),
    h('p', { class: 'lead', text: t().menu.lead }),
    h('div', { class: 'column' }, [
      nameField(s, a.change),
      button(t().menu.solo, a.solo, 'main'),
      button(t().menu.create, a.create),
      button(t().menu.join, a.join),
      h('div', { class: 'row' }, [button(t().menu.settings, a.settings, 'small'), button(t().menu.help, a.help, 'small'), otherLanguage(a.speak)]),
    ]),
  ]), 'menu')

export const soloScreen = (s: Settings, change: Change, start: Act, back: Act): HTMLElement =>
  h('main', { class: 'screen menu' }, [
    h('div', { class: 'column wide' }, [
      h('h1', { text: t().soloTitle }),
      matchPicker(s, change),
      h('div', { class: 'row' }, [button(t().play, start, 'main'), button(t().back, back)]),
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

export const settingsScreen = (s: Settings, change: Change, speak: (lang: Lang) => void, back: Act): HTMLElement =>
  marked(panel(t().settings.title, [
    slider(t().settings.sensitivity, s.sensitivity, [0.1, 4, 0.05], (v) => decimal(v, 2), (sensitivity) => change({ sensitivity })),
    slider(t().settings.sound, s.sound, [0, 1, 0.05], asPercent, (sound) => change({ sound })),
    slider(t().settings.music, s.music, [0, 1, 0.05], asPercent, (music) => change({ music })),
    h('div', { class: 'field' }, [
      t().settings.language,
      group('seg', LANGS.map((l) => [l, LANG_NAME[l]] as const), s.lang, t().settings.language, speak),
    ]),
    button(t().settings.done, back, 'main'),
  ]), 'settings')

export const helpScreen = (back: Act): HTMLElement =>
  panel(t().help.title, [
    h('dl', { class: 'modes' }, MODE_IDS.flatMap((id) => [h('dt', { text: t().modes[id] }), h('dd', { text: modeRule(id) })])),
    h('dl', { class: 'keys' }, t().help.keys.flatMap(([k, v]) => [h('dt', {}, [h('kbd', { text: k })]), h('dd', { text: v })])),
    h('p', { text: t().help.slime }),
    button(t().ok, back, 'main'),
  ])

export const joinScreen = (code: string, s: Settings, change: Change, join: (code: string) => void, back: Act): HTMLElement => {
  const input = h('input', { attrs: { placeholder: t().join.example, autocomplete: 'off', spellcheck: 'false', maxlength: '200' } })
  input.value = code
  const go = () => join(input.value)
  input.addEventListener('keydown', (e) => e.key === 'Enter' && go())
  return panel(code ? t().join.invited : t().join.title, [
    nameField(s, change),
    h('label', { class: 'field' }, [t().join.code, input]),
    h('div', { class: 'row' }, [button(t().join.go, go, 'main'), button(t().back, back)]),
  ])
}

export const pauseScreen = (online: boolean, resume: Act, settings: Act, leave: Act): HTMLElement =>
  panel(t().pause.title, [
    online ? h('p', { text: t().pause.online }) : null,
    button(t().pause.resume, resume, 'main'),
    button(t().menu.settings, settings),
    button(t().toMenu, leave),
  ])

/** Матч уже идёт, но мышь ещё не захвачена. */
export const readyScreen = (go: Act): HTMLElement =>
  panel(t().ready.title, [h('p', { text: t().ready.text }), button(t().play, go, 'main')])

export const messageScreen = ({ title, text }: Note, act: string, done: Act): HTMLElement =>
  panel(title, [h('p', { text }), button(act, done, 'main')])

export const waitScreen = ({ title, text }: Note, cancel: Act): HTMLElement =>
  panel(title, [h('p', { text, attrs: { role: 'status' } }), button(t().cancel, cancel)])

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
    h('li', {}, [p.name, p.id === v.hostId && h('small', { text: t().room.host }), p.id === v.selfId && h('small', { text: t().room.you })]),
  )
  const empty = Math.max(0, v.teamSize - members.length)
  for (let i = 0; i < empty; i++) items.push(h('li', { class: 'empty', text: t().room.empty }))
  return h('div', { class: 'team', attrs: { style: `--c:${TEAM_HEX[team]}` } }, [h('h3', { text: t().teams[team] }), h('ul', {}, items)])
}

const copyRow = (link: string): HTMLElement => {
  const input = h('input', { attrs: { readonly: '', value: link, 'aria-label': t().room.link } })
  const copy = button(t().room.copy, () => {
    input.select()
    navigator.clipboard.writeText(link).then(
      () => (copy.textContent = t().room.copied),
      () => (copy.textContent = t().room.copyFailed),
    )
  }, 'small')
  return h('div', { class: 'link' }, [input, copy])
}

export const lobbyScreen = (v: LobbyView, a: LobbyActions): HTMLElement => {
  const { room } = t()
  const [before, after] = room.invite
  return marked(panel(room.title, [
    h('p', {}, [before, h('span', { class: 'code', text: v.code }), after]),
    copyRow(v.link),
    h('div', { class: 'teams' }, TEAMS.map((t) => teamColumn(v, t))),
    v.isHost ? matchPicker(v, a.change) : matchSummary(v),
    v.isHost ? null : h('p', { text: room.wait, attrs: { role: 'status' } }),
    h('div', { class: 'row' }, [
      v.isHost ? button(room.start, a.start, 'main') : null,
      button(room.swap, a.swap),
      button(room.leave, a.leave),
    ].filter((b): b is HTMLButtonElement => b !== null)),
  ], true), 'lobby')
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
    h('thead', {}, [h('tr', {}, t().result.columns.map((text) => h('th', { text })))]),
    h('tbody', {}, rows.map((a) =>
      h('tr', { class: a.isSelf ? 'me' : '' }, [
        h('td', {}, [h('i', { class: 'dot', attrs: { style: `--c:${TEAM_HEX[a.team]}` } }), a.name]),
        h('td', { text: t().meters(Math.round(a.stats.painted * cells)) }),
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
  const { result } = t()
  const title = r.winner === 0 ? result.draw : r.winner === team ? result.win : result.loss
  const box = panel('', [
    h('div', { class: 'result', text: title }),
    h('p', { text: verdict(r.score, r.winner) }),
    duelBar(r.score),
    scoreTable(actors, cellArea, r.score.mode === 'brawl'),
    a.again ? null : h('p', { class: 'hint', text: result.hint }),
    h('div', { class: 'row' }, [
      ...(a.again ? [button(result.again, a.again, 'main')] : []),
      ...(a.lobby ? [button(result.lobby, a.lobby)] : []),
      button(t().toMenu, a.leave),
    ]),
  ], true)
  box.querySelector('h2')?.remove()
  return box
}
