import { BOT_NAMES } from '../core/squad'
import { en } from './en'
import type { Words } from './ru'
import { ru } from './ru'

export type { Note, Words } from './ru'
export type Lang = 'en' | 'ru'

export const LANGS: readonly Lang[] = ['en', 'ru']
/** Язык называет себя сам: переключатель должен найти и тот, кто не понимает текущий. */
export const LANG_NAME: Readonly<Record<Lang, string>> = { en: 'English', ru: 'Русский' }

const WORDS: Readonly<Record<Lang, Words>> = { en, ru }

let now: Lang = 'en'
const listeners: (() => void)[] = []

export const language = (): Lang => now
/** Тексты на текущем языке. Вызывать при показе, а не хранить: язык меняют на ходу. */
export const t = (): Words => WORDS[now]
export const wordsOf = (lang: Lang): Words => WORDS[lang]

/** Для надписей, которые нарисованы один раз: их надо перерисовать. */
export const onLanguage = (redraw: () => void): void => {
  listeners.push(redraw)
}

export const setLanguage = (lang: Lang): void => {
  if (lang === now) return
  now = lang
  for (const redraw of listeners) redraw()
}

export const langOf = (v: unknown): Lang | null => LANGS.find((l) => l === v) ?? null

/** Первый знакомый язык из списка браузера, а если такого нет — английский. */
export const detectLanguage = (wanted: readonly string[]): Lang => {
  for (const tag of wanted) {
    const hit = langOf(tag.toLowerCase().split('-')[0])
    if (hit) return hit
  }
  return 'en'
}

/** По сети боты ходят под русскими именами, а видит их каждый на своём языке. */
export const botName = (raw: string): string => {
  const i = BOT_NAMES.indexOf(raw)
  if (i >= 0) return t().bots[i] ?? raw
  const extra = /^Бот (\d+)$/.exec(raw)
  return extra ? t().bot(extra[1]!) : raw
}
