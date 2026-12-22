export const NAME_LIMIT = 16

/** Имя из поля ввода или из сети: без управляющих и невидимых символов, разумной длины. */
export const cleanName = (raw: unknown): string => {
  if (typeof raw !== 'string') return ''
  return raw.slice(0, 200).replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, NAME_LIMIT)
}
