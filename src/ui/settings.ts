import type { Difficulty } from '../core/bot'
import type { MapId } from '../core/map'
import { mapIdOf } from '../core/maps'
import type { ModeId } from '../core/mode'
import { modeIdOf } from '../core/mode'
import { clamp } from '../core/vec'
import type { Lang } from '../i18n'
import { LANGS, detectLanguage, langOf, wordsOf } from '../i18n'
import { cleanName } from '../net/names'

export interface Settings {
  readonly lang: Lang
  readonly name: string
  readonly sensitivity: number
  readonly sound: number
  readonly music: number
  readonly map: MapId
  readonly mode: ModeId
  readonly teamSize: number
  readonly difficulty: Difficulty
}

const KEY = 'slime-strike:settings'
const LUCK = Math.random()

/** Имя для новичка: одно и то же, пока открыта страница. */
const randomName = (lang: Lang): string => {
  const { players } = wordsOf(lang)
  return players[Math.floor(LUCK * players.length)]!
}

const DEFAULTS: Omit<Settings, 'lang' | 'name'> = {
  sensitivity: 1,
  sound: 0.7,
  music: 0.35,
  map: 'tray',
  mode: 'paint',
  teamSize: 3,
  difficulty: 'normal',
}

const numberIn = (v: unknown, lo: number, hi: number, or: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : or

const browserLanguages = (): readonly string[] => (typeof navigator === 'undefined' ? [] : (navigator.languages ?? []))

export const parseSettings = (raw: unknown, wanted = browserLanguages()): Settings => {
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  const difficulty = o['difficulty']
  const chosen = langOf(o['lang'])
  const lang = chosen ?? detectLanguage(wanted)
  const settings: Settings = {
    lang,
    name: cleanName(o['name']) || randomName(lang),
    sensitivity: numberIn(o['sensitivity'], 0.1, 4, DEFAULTS.sensitivity),
    sound: numberIn(o['sound'], 0, 1, DEFAULTS.sound),
    music: numberIn(o['music'], 0, 1, DEFAULTS.music),
    map: mapIdOf(o['map']) ?? DEFAULTS.map,
    mode: modeIdOf(o['mode']) ?? DEFAULTS.mode,
    teamSize: Math.round(numberIn(o['teamSize'], 1, 3, DEFAULTS.teamSize)),
    difficulty: difficulty === 'easy' || difficulty === 'normal' || difficulty === 'hard' ? difficulty : DEFAULTS.difficulty,
  }
  // Настройки прошлой версии языка не знали: придуманное игрой имя переводим вместе с меню.
  return chosen ? settings : withLanguage(settings, lang)
}

/** Меняет язык. Имя, которое придумала игра, переводится, а своё остаётся своим. */
export const withLanguage = (s: Settings, lang: Lang): Settings => {
  const i = LANGS.map((l) => wordsOf(l).players.indexOf(s.name)).find((n) => n >= 0)
  return { ...s, lang, name: i === undefined ? s.name : (wordsOf(lang).players[i] ?? s.name) }
}

/** Хранилище может быть закрыто (приватный режим, iframe): тогда просто играем со значениями по умолчанию. */
export const loadSettings = (): Settings => {
  try {
    return parseSettings(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
  } catch {
    return parseSettings(null)
  }
}

export const saveSettings = (s: Settings): void => {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    // Настройки проживут до закрытия вкладки.
  }
}
