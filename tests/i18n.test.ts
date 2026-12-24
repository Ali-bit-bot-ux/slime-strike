import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HostSession } from '../src/app/hostSession'
import type { MatchScore } from '../src/core/mode'
import { BOT_NAMES } from '../src/core/squad'
import type { Lang } from '../src/i18n'
import { LANGS, botName, detectLanguage, onLanguage, setLanguage, t, wordsOf } from '../src/i18n'
import { NAME_LIMIT, cleanName } from '../src/net/names'
import { goalText, modeRule, modeTask, scoreText, verdict } from '../src/ui/names'
import { parseSettings, withLanguage } from '../src/ui/settings'

beforeEach(() => setLanguage('en'))
afterEach(() => vi.unstubAllGlobals())

/** Все строки словаря с путём к ним. Функции вызываются с примерами. */
const texts = (v: unknown, path: string): readonly (readonly [string, string])[] => {
  if (typeof v === 'string') return [[path, v]]
  if (typeof v === 'function') {
    const list = path.endsWith('anyFoes')
    return texts((v as (...a: unknown[]) => unknown)(list ? [10, 22] : 7, 7), `${path}()`)
  }
  return Object.entries(v as object).flatMap(([k, x]) => texts(x, `${path}.${k}`))
}

describe('словари', () => {
  it('в обоих одинаковый набор текстов: и ключи, и длина списков', () => {
    const paths = (lang: Lang) => texts(wordsOf(lang), '').map(([p]) => p)
    expect(paths('en')).toEqual(paths('ru'))
  })

  it('ни одного пустого текста, а в английском ни одной русской буквы', () => {
    for (const lang of LANGS) for (const [path, text] of texts(wordsOf(lang), lang)) expect(text.trim(), path).not.toBe('')
    for (const [path, text] of texts(wordsOf('en'), 'en')) expect(text, path).not.toMatch(/[а-яё]/i)
  })

  it('имена ботов и новичков годятся как имена игроков и не повторяются', () => {
    for (const lang of LANGS) {
      for (const list of [wordsOf(lang).bots, wordsOf(lang).players]) {
        expect(new Set(list).size).toBe(list.length)
        for (const name of list) {
          expect(cleanName(name)).toBe(name)
          expect(name.length).toBeLessThanOrEqual(NAME_LIMIT)
        }
      }
    }
  })
})

describe('выбор языка', () => {
  it.each([
    [['ru-RU', 'en'], 'ru'],
    [['en-US'], 'en'],
    [['de-DE', 'ru', 'en'], 'ru'],
    [['de-DE', 'fr'], 'en'],
    [['EN-gb'], 'en'],
    [[], 'en'],
  ] as const)('браузер %j → %s', (wanted, lang) => {
    expect(detectLanguage(wanted)).toBe(lang)
  })

  it('выбранный игроком важнее языка браузера, а испорченный не принимается', () => {
    expect(parseSettings({ lang: 'en' }, ['ru']).lang).toBe('en')
    expect(parseSettings({ lang: 'xx' }, ['ru']).lang).toBe('ru')
    expect(parseSettings(null, ['fr']).lang).toBe('en')
  })

  it('новичок получает имя на своём языке, при смене языка оно переводится', () => {
    const fresh = parseSettings(null, ['en'])
    expect(wordsOf('en').players).toContain(fresh.name)
    const moved = withLanguage(fresh, 'ru')
    expect(wordsOf('ru').players.indexOf(moved.name)).toBe(wordsOf('en').players.indexOf(fresh.name))
    expect(withLanguage(parseSettings({ name: 'Вася' }, ['ru']), 'en')).toMatchObject({ name: 'Вася', lang: 'en' })
  })

  it('после обновления игры придуманное имя переводится под язык браузера, а своё нет', () => {
    expect(parseSettings({ name: 'Желешка', sound: 0.5 }, ['en'])).toMatchObject({ name: 'Wobbly', lang: 'en', sound: 0.5 })
    expect(parseSettings({ name: 'Желешка', lang: 'en' }, ['en']).name).toBe('Желешка')
    expect(parseSettings({ name: 'Вася' }, ['en']).name).toBe('Вася')
  })

  it('о смене узнают нарисованные надписи, о повторе — нет', () => {
    const redraw = vi.fn()
    onLanguage(redraw)
    setLanguage('en')
    expect(redraw).not.toHaveBeenCalled()
    setLanguage('ru')
    expect(redraw).toHaveBeenCalledTimes(1)
  })
})

describe('имена ботов', () => {
  it('в игре хранятся одни и те же, а показываются на языке игрока', () => {
    expect(botName(BOT_NAMES[0]!)).toBe(t().bots[0])
    expect(botName('Бот 14')).toBe('Bot 14')
    expect(botName('Vasya')).toBe('Vasya')
    setLanguage('ru')
    expect(botName(BOT_NAMES[0]!)).toBe(BOT_NAMES[0])
  })

  it('кадр боя называет ботов по-английски, а человека не трогает', () => {
    const match = new HostSession({ map: 'tray', mode: 'paint', teamSize: 3, difficulty: 'normal', seed: 4 }, { id: 1, name: 'Студень', team: 1 })
    const { actors } = match.frame()
    for (const a of actors.filter((x) => x.isBot)) expect(wordsOf('en').bots).toContain(a.name)
    expect(actors.find((a) => a.isSelf)!.name).toBe('Студень')
    // По сети имя уходит прежним: его поймёт и старая версия игры.
    expect(match.world.actors.filter((a) => a.control === 'bot').every((a) => BOT_NAMES.includes(a.name))).toBe(true)
  })
})

describe('английские подписи', () => {
  const score = (over: Partial<MatchScore>): MatchScore => ({ mode: 'paint', lime: 0, berry: 0, goal: 0, holder: 0, ...over })

  it('числа с точкой, слова в нужном числе', () => {
    expect(scoreText('paint', 0.4567)).toBe('45.7%')
    expect(modeRule('brawl', 1)).toContain('pop 10 opponents')
    expect(modeRule('brawl')).toContain('10, 16 or 22 opponents')
    expect(modeTask(score({ mode: 'brawl', goal: 1 }))).toContain('1 opponent')
    expect(modeTask(score({ mode: 'brawl', goal: 1 }))).not.toContain('opponents')
  })

  it('чей трон и кто победил', () => {
    expect(goalText(score({ mode: 'throne', holder: 1 }), 1)).toBe('The throne is yours')
    expect(goalText(score({ mode: 'throne', holder: 1 }), 2)).toBe('Enemies hold the throne')
    expect(verdict(score({ mode: 'throne', goal: 60, lime: 60 }), 1)).toBe('Team Lime held the throne for 60 seconds.')
    expect(verdict(score({}), 0)).toBe('Both teams painted the same amount.')
  })
})
