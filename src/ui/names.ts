import type { MapId } from '../core/map'
import type { MatchScore, ModeId } from '../core/mode'
import { goalFor } from '../core/mode'
import type { Team } from '../core/config'
import { TEAM_NAME } from '../render/palette'
import { percent } from './dom'

export const MAP_NAME: Readonly<Record<MapId, string>> = { tray: 'Поднос', cake: 'Торт', fridge: 'Холодильник' }
export const MODE_NAME: Readonly<Record<ModeId, string>> = { paint: 'Закрась всё', throne: 'Сахарный трон', brawl: 'Желейная бойня' }

/** Кого выбить: «10 соперников», «22 соперника». */
const foes = (n: number): string => {
  const teen = n % 100 >= 11 && n % 100 <= 14
  return `${n} ${!teen && n % 10 >= 1 && n % 10 <= 4 ? 'соперника' : 'соперников'}`
}

const BRAWL_GOALS = [1, 2, 3].map((size) => goalFor('brawl', size))
/** «10, 16 или 22 соперника»: для справки, где размер команд ещё не выбран. */
const anyFoes = `${BRAWL_GOALS.slice(0, -1).join(', ')} или ${foes(BRAWL_GOALS[BRAWL_GOALS.length - 1]!)}, смотря по размеру команд`

/** Правило одной строкой: для меню и лобби. Без размера команд — для справки. */
export const modeRule = (mode: ModeId, teamSize?: number): string => {
  if (mode === 'throne') return `Закрасьте пол под короной и держите его. Побеждает команда, которая первой наберёт ${goalFor(mode, teamSize ?? 1)} секунд.`
  if (mode === 'brawl') return `Краска в счёт не идёт. Побеждает команда, которая первой выбьет ${teamSize ? foes(goalFor(mode, teamSize)) : anyFoes}.`
  return 'За три минуты закрасьте больше пола, чем соперники.'
}

/** Что делать прямо сейчас: на отсчёте перед матчем. */
export const modeTask = (s: MatchScore): string => {
  if (s.mode === 'throne') return `Закрасьте пол под короной и продержитесь ${s.goal} секунд`
  if (s.mode === 'brawl') return `Первыми выбейте ${foes(s.goal)}`
  return 'Закрасьте больше пола, чем соперники'
}

export const scoreText = (mode: ModeId, v: number): string => (mode === 'paint' ? percent(v) : String(Math.floor(v + 1e-6)))

/** Подпись под полосой счёта. Пустая строка — подпись не нужна. */
export const goalText = (s: MatchScore, me: Team): string => {
  if (s.mode === 'brawl') return `До ${s.goal} выбитых`
  if (s.mode === 'paint') return ''
  if (s.holder === 0) return 'Трон свободен'
  return s.holder === me ? 'Трон ваш' : 'Трон у соперников'
}

export const verdict = (s: MatchScore, winner: Team | 0): string => {
  if (winner === 0) return s.mode === 'paint' ? 'Команды закрасили поровну.' : 'Очков у команд поровну.'
  const name = `Команда «${TEAM_NAME[winner]}»`
  const reached = s.goal > 0 && Math.max(s.lime, s.berry) >= s.goal
  if (s.mode === 'throne') return reached ? `${name} продержалась на троне ${s.goal} секунд.` : `${name} сидела на троне дольше.`
  if (s.mode === 'brawl') return reached ? `${name} первой выбила ${foes(s.goal)}.` : `${name} выбила больше соперников.`
  return `${name} закрасила больше пола.`
}
