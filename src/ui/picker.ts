import type { Difficulty } from '../core/bot'
import type { MapId } from '../core/map'
import { MAP_IDS } from '../core/maps'
import type { ModeId } from '../core/mode'
import { MODE_IDS } from '../core/mode'
import { getArena } from '../core/world'
import { t } from '../i18n'
import { INK, LOOK_HEX } from '../render/palette'
import { h } from './dom'
import { modeRule } from './names'

/** Правила матча, которые выбирает игрок. */
export interface MatchChoice {
  readonly map: MapId
  readonly mode: ModeId
  readonly teamSize: number
  readonly difficulty: Difficulty
}

export type Pick = (patch: Partial<MatchChoice>) => void

const SIZES = [1, 2, 3] as const
const LEVELS: readonly Difficulty[] = ['easy', 'normal', 'hard']

/** Ряд кнопок, из которых нажата одна. */
export const group = <T extends string | number>(
  kind: string,
  options: readonly (readonly [T, Node | string])[],
  value: T,
  label: string,
  change: (v: T) => void,
): HTMLElement => {
  const box = h('div', { class: kind, attrs: { role: 'group', 'aria-label': label } })
  const mark = (v: T) => [...box.children].forEach((b, i) => b.setAttribute('aria-pressed', String(options[i]![0] === v)))
  for (const [v, face] of options) box.append(h('button', { type: 'button', on: { click: () => (mark(v), change(v)) } }, [face]))
  mark(value)
  return box
}

const SVG = 'http://www.w3.org/2000/svg'
const shape = (tag: string, attrs: Readonly<Record<string, string | number>>): SVGElement => {
  const el = document.createElementNS(SVG, tag)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v))
  return el
}

/** План карты сверху, нарисованный по тем же данным, что и сама карта. */
export const mapPlan = (id: MapId): SVGElement => {
  const { map } = getArena(id)
  const { halfX, halfZ } = map
  const svg = shape('svg', { viewBox: `${-halfX - 0.5} ${-halfZ - 0.5} ${halfX * 2 + 1} ${halfZ * 2 + 1}`, class: 'plan', 'aria-hidden': 'true' })
  const inside = map.solids.filter((s) => s.max.y < 30).sort((a, b) => a.max.y - b.max.y)
  for (const s of inside) {
    svg.append(shape('rect', {
      x: s.min.x, y: s.min.z, width: s.max.x - s.min.x, height: s.max.z - s.min.z,
      fill: LOOK_HEX[s.look], stroke: INK, 'stroke-width': 0.45,
    }))
  }
  return svg
}

const mapFace = (id: MapId): Node => h('span', {}, [mapPlan(id), t().maps[id]])

const field = (label: string, ...children: readonly Node[]): HTMLElement => h('div', { class: 'field' }, [label, ...children])

/** Режим, карта, размер команд и боты. */
export const matchPicker = (c: MatchChoice, pick: Pick): HTMLElement => {
  const { picker: say, modes } = t()
  let now = c
  const rule = h('p', { class: 'hint rule', attrs: { 'aria-live': 'polite' } })
  const tell = () => (rule.textContent = modeRule(now.mode, now.teamSize))
  const change: Pick = (patch) => {
    now = { ...now, ...patch }
    tell()
    pick(patch)
  }
  tell()
  return h('div', { class: 'picker' }, [
    field(say.mode, group('seg', MODE_IDS.map((id) => [id, modes[id]] as const), c.mode, say.mode, (mode) => change({ mode })), rule),
    field(say.map, group('maps', MAP_IDS.map((id) => [id, mapFace(id)] as const), c.map, say.map, (map) => change({ map }))),
    field(say.size, group('seg', SIZES.map((n) => [n, say.versus(n)] as const), c.teamSize as 1 | 2 | 3, say.size, (teamSize) => change({ teamSize }))),
    field(say.bots, group('seg', LEVELS.map((id) => [id, say.levels[id]] as const), c.difficulty, say.difficulty, (difficulty) => change({ difficulty }))),
  ])
}

/** То же для гостя: менять нельзя, только видно, что выбрал создатель. */
export const matchSummary = (c: MatchChoice): HTMLElement =>
  h('div', { class: 'summary' }, [
    mapPlan(c.map),
    h('div', {}, [h('b', { text: t().picker.summary(t().modes[c.mode], t().maps[c.map]) }), h('p', { text: modeRule(c.mode, c.teamSize) })]),
  ])
