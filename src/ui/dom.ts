import { t } from '../i18n'

type Child = Node | string | null | false

interface Props {
  readonly class?: string
  readonly text?: string
  readonly title?: string
  readonly type?: string
  readonly disabled?: boolean
  readonly attrs?: Readonly<Record<string, string>>
  readonly on?: Readonly<Record<string, (e: Event) => void>>
}

/** Создаёт элемент. Текст ставится только через textContent: имена игроков из сети не станут разметкой. */
export const h = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  children: readonly Child[] = [],
): HTMLElementTagNameMap[K] => {
  const el = document.createElement(tag)
  if (props.class) el.className = props.class
  if (props.text !== undefined) el.textContent = props.text
  if (props.title) el.title = props.title
  for (const [k, v] of Object.entries(props.attrs ?? {})) el.setAttribute(k, v)
  if (props.type) el.setAttribute('type', props.type)
  if (props.disabled) el.setAttribute('disabled', '')
  for (const [k, fn] of Object.entries(props.on ?? {})) el.addEventListener(k, fn)
  for (const c of children) if (c) el.append(c)
  return el
}

/** Меняет текст, только если он другой: лишние перерисовки не нужны. */
export const setText = (el: HTMLElement, text: string): void => {
  if (el.textContent !== text) el.textContent = text
}

export const setVar = (el: HTMLElement, name: string, value: string): void => {
  if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value)
}

/** Дробь с запятой или точкой, как принято в языке. */
export const decimal = (v: number, digits: number): string => v.toFixed(digits).replace('.', t().decimal)

export const percent = (v: number): string => `${decimal(v * 100, 1)}%`

export const clock = (seconds: number): string => {
  const s = Math.max(0, Math.ceil(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
