const NS = 'http://www.w3.org/2000/svg'

const el = (tag: string, attrs: Readonly<Record<string, string>>, children: readonly Element[] = [], text = ''): SVGElement => {
  const e = document.createElementNS(NS, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v)
  if (text) e.textContent = text
  e.append(...children)
  return e
}

/** Потёки под буквами: x, верх, длина, толщина. */
const DRIPS: readonly (readonly [number, number, number, number, string])[] = [
  [42, 112, 26, 15, 'a'], [120, 116, 14, 12, 'a'], [196, 112, 34, 16, 'a'], [322, 114, 18, 12, 'a'],
  [88, 214, 30, 15, 'b'], [262, 216, 15, 12, 'b'], [398, 214, 27, 15, 'b'],
]

const layer = (stroke: boolean): SVGElement => {
  const ink = '#2b1220'
  const fill = (k: string) => (stroke ? ink : k === 'a' ? '#a6ee00' : '#6a35ff')
  const line: Record<string, string> = stroke ? { stroke: ink, 'stroke-width': '17', 'stroke-linejoin': 'round' } : {}
  const word = (text: string, y: string, k: string) =>
    el('text', { x: '16', y, 'font-size': '124', 'font-weight': '900', 'letter-spacing': '-3', fill: fill(k), ...line }, [], text)
  const drips = DRIPS.map(([x, y, len, w, k]) =>
    el('rect', { x: String(x), y: String(y - 20), width: String(w), height: String(len + 20), rx: String(w / 2), fill: fill(k), ...line }),
  )
  return el('g', { 'font-family': "'Rubik Variable', sans-serif" }, [word('SLIME', '118', 'a'), word('STRIKE', '220', 'b'), ...drips])
}

/** Логотип рисуется кодом: две строки букв, из которых капает краска. */
export const logo = (): Element =>
  el('svg', { viewBox: '0 0 500 262', class: 'logo', role: 'img', 'aria-label': 'Slime Strike' }, [layer(true), layer(false)])
