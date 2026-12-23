import type { Difficulty } from '../core/bot'
import type { MapId } from '../core/map'
import { mapIdOf } from '../core/maps'
import type { ModeId } from '../core/mode'
import { modeIdOf } from '../core/mode'
import { clamp } from '../core/vec'
import { cleanName } from '../net/names'

export interface Settings {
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
const FUNNY = ['Желешка', 'Плюх', 'Кисельник', 'Брызгун', 'Мармелад', 'Шлёпик', 'Липучка']

const DEFAULTS: Settings = {
  name: FUNNY[Math.floor(Math.random() * FUNNY.length)]!,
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

export const parseSettings = (raw: unknown): Settings => {
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  const difficulty = o['difficulty']
  return {
    name: cleanName(o['name']) || DEFAULTS.name,
    sensitivity: numberIn(o['sensitivity'], 0.1, 4, DEFAULTS.sensitivity),
    sound: numberIn(o['sound'], 0, 1, DEFAULTS.sound),
    music: numberIn(o['music'], 0, 1, DEFAULTS.music),
    map: mapIdOf(o['map']) ?? DEFAULTS.map,
    mode: modeIdOf(o['mode']) ?? DEFAULTS.mode,
    teamSize: Math.round(numberIn(o['teamSize'], 1, 3, DEFAULTS.teamSize)),
    difficulty: difficulty === 'easy' || difficulty === 'normal' || difficulty === 'hard' ? difficulty : DEFAULTS.difficulty,
  }
}

/** Хранилище может быть закрыто (приватный режим, iframe): тогда просто играем со значениями по умолчанию. */
export const loadSettings = (): Settings => {
  try {
    return parseSettings(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
  } catch {
    return DEFAULTS
  }
}

export const saveSettings = (s: Settings): void => {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    // Настройки проживут до закрытия вкладки.
  }
}
