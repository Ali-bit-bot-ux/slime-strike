import { beforeAll, describe, expect, it } from 'vitest'
import type { MatchScore } from '../src/core/mode'
import { setLanguage } from '../src/i18n'
import { goalText, modeRule, modeTask, scoreText, verdict } from '../src/ui/names'
import { parseSettings } from '../src/ui/settings'

beforeAll(() => setLanguage('ru'))

const score = (over: Partial<MatchScore>): MatchScore => ({ mode: 'paint', lime: 0, berry: 0, goal: 0, holder: 0, ...over })

describe('подписи счёта', () => {
  it('площадь в процентах, остальное целыми очками', () => {
    expect(scoreText('paint', 0.4567)).toBe('45,7%')
    expect(scoreText('throne', 41.98)).toBe('41')
    expect(scoreText('brawl', 7)).toBe('7')
  })

  it('чей трон — с точки зрения игрока', () => {
    expect(goalText(score({ mode: 'throne', holder: 0 }), 1)).toBe('Трон свободен')
    expect(goalText(score({ mode: 'throne', holder: 1 }), 1)).toBe('Трон ваш')
    expect(goalText(score({ mode: 'throne', holder: 1 }), 2)).toBe('Трон у соперников')
    expect(goalText(score({ mode: 'brawl', goal: 22 }), 1)).toBe('До 22 выбитых')
    expect(goalText(score({}), 1)).toBe('')
  })

  it('итог объясняет, за что победа', () => {
    expect(verdict(score({ lime: 0.5, berry: 0.4 }), 1)).toContain('закрасила больше пола')
    expect(verdict(score({ mode: 'throne', goal: 60, lime: 60, berry: 12 }), 1)).toContain('60 секунд')
    expect(verdict(score({ mode: 'throne', goal: 60, lime: 30, berry: 12 }), 1)).toContain('дольше')
    expect(verdict(score({ mode: 'brawl', goal: 10, lime: 4, berry: 10 }), 2)).toContain('первой выбила 10 соперников')
    expect(verdict(score({ mode: 'brawl', goal: 10, lime: 4, berry: 4 }), 0)).toBe('Очков у команд поровну.')
    expect(modeTask(score({ mode: 'throne', goal: 60 }))).toContain('60')
  })
})

describe('число и слово', () => {
  it.each([[10, '10 соперников'], [16, '16 соперников'], [22, '22 соперника'], [1, '1 соперника'], [11, '11 соперников'], [14, '14 соперников']])('%i', (goal, words) => {
    expect(modeTask(score({ mode: 'brawl', goal }))).toContain(words)
    expect(verdict(score({ mode: 'brawl', goal, lime: goal }), 1)).toContain(words)
  })

  it('правило бойни называет цель для размера команд, а справка — все цели', () => {
    expect(modeRule('brawl', 1)).toContain('10 соперников')
    expect(modeRule('brawl', 3)).toContain('22 соперника')
    expect(modeRule('brawl')).toContain('10, 16 или 22 соперника')
  })
})

describe('настройки', () => {
  it('помнят карту и режим, а незнакомые заменяют', () => {
    expect(parseSettings({ map: 'cake', mode: 'throne' })).toMatchObject({ map: 'cake', mode: 'throne' })
    expect(parseSettings({ map: 'mars', mode: 5 })).toMatchObject({ map: 'tray', mode: 'paint' })
    // Настройки прошлой версии игры, где карты и режима ещё не было.
    expect(parseSettings({ name: 'Вася', teamSize: 2, difficulty: 'hard' })).toMatchObject({ name: 'Вася', map: 'tray', mode: 'paint', teamSize: 2 })
  })
})
