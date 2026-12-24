import type { Team } from '../core/config'
import type { MatchScore, ModeId } from '../core/mode'
import { goalFor } from '../core/mode'
import { t } from '../i18n'
import { percent } from './dom'

const BRAWL_GOALS = [1, 2, 3].map((size) => goalFor('brawl', size))

/** Правило одной строкой: для меню и лобби. Без размера команд — для справки. */
export const modeRule = (mode: ModeId, teamSize?: number): string => {
  const { rule, foes } = t()
  if (mode === 'throne') return rule.throne(goalFor(mode, teamSize ?? 1))
  if (mode === 'brawl') return rule.brawl(teamSize ? foes(goalFor(mode, teamSize)) : rule.anyFoes(BRAWL_GOALS))
  return rule.paint
}

/** Что делать прямо сейчас: на отсчёте перед матчем. */
export const modeTask = (s: MatchScore): string => {
  const { task } = t()
  return s.mode === 'paint' ? task.paint : task[s.mode](s.goal)
}

export const scoreText = (mode: ModeId, v: number): string => (mode === 'paint' ? percent(v) : String(Math.floor(v + 1e-6)))

/** Подпись под полосой счёта. Пустая строка — подпись не нужна. */
export const goalText = (s: MatchScore, me: Team): string => {
  const { goal } = t()
  if (s.mode === 'brawl') return goal.brawl(s.goal)
  if (s.mode === 'paint') return ''
  if (s.holder === 0) return goal.free
  return s.holder === me ? goal.ours : goal.theirs
}

export const verdict = (s: MatchScore, winner: Team | 0): string => {
  const { verdict: say, teams } = t()
  if (winner === 0) return s.mode === 'paint' ? say.drawPaint : say.drawScore
  const team = teams[winner]
  const reached = s.goal > 0 && Math.max(s.lime, s.berry) >= s.goal
  if (s.mode === 'throne') return reached ? say.throneGoal(team, s.goal) : say.throne(team)
  if (s.mode === 'brawl') return reached ? say.brawlGoal(team, s.goal) : say.brawl(team)
  return say.paint(team)
}
