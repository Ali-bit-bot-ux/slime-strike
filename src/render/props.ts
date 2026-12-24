/** Гигантская еда вокруг арены. Все модели собраны из простых тел. */
import type { BufferGeometry } from 'three'
import {
  BoxGeometry,
  CanvasTexture,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  SphereGeometry,
  TorusGeometry,
  Vector2,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { onLanguage, t } from '../i18n'
import { HEX } from './palette'
import { mergeParts, paintPart, toonModel } from './toon'

export const at = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): Matrix4 =>
  new Matrix4().makeRotationFromEuler(new Euler(rx, ry, rz)).setPosition(x, y, z)

/** Уровень столешницы: арена стоит на ней. */
export const TABLE_Y = -1.2

export const lathe = (points: readonly (readonly [number, number])[], seg = 28) =>
  new LatheGeometry(points.map(([x, y]) => new Vector2(x, y)), seg)

export const jar = (x: number, z: number, jam: string, lid: string, k = 1): BufferGeometry[] => [
  paintPart(lathe([[0, 0], [5 * k, 0], [5.6 * k, 0.8 * k], [5.6 * k, 9 * k], [4.4 * k, 10.6 * k], [0, 10.6 * k]]), jam, at(x, TABLE_Y, z)),
  paintPart(new CylinderGeometry(4.9 * k, 4.9 * k, 2 * k, 28), lid, at(x, TABLE_Y + 11.4 * k, z)),
  paintPart(new CylinderGeometry(5.72 * k, 5.72 * k, 4.4 * k, 28, 1, true), HEX.cream, at(x, TABLE_Y + 4.8 * k, z)),
]

export const mug = (x: number, z: number): BufferGeometry[] => [
  paintPart(lathe([[0, 0], [5.4, 0], [6, 0.8], [6.3, 11], [5.6, 11], [5.4, 9.6], [0, 9.6]]), HEX.coral, at(x, TABLE_Y, z)),
  paintPart(new CylinderGeometry(5.5, 5.5, 0.3, 28), HEX.choco, at(x, TABLE_Y + 9.7, z)),
  paintPart(new TorusGeometry(3.1, 0.8, 10, 22), HEX.coral, at(x + 7.2, TABLE_Y + 5.6, z)),
  paintPart(new TorusGeometry(6.2, 0.35, 8, 34), HEX.cream, at(x, TABLE_Y + 8, z, Math.PI / 2)),
]

export const donut = (x: number, z: number, glaze: string, y = 0): BufferGeometry[] => {
  const base = TABLE_Y + 1.9 + y
  const sprinkles = Array.from({ length: 16 }, (_, i) => {
    const a = i * 2.4
    const r = 4.1 + Math.sin(i * 5) * 0.8
    const hex = [HEX.cream, HEX.tomato, HEX.wafer][i % 3]!
    return paintPart(new BoxGeometry(0.75, 0.2, 0.2), hex, at(x + Math.cos(a) * r, base + 2.02, z + Math.sin(a) * r, 0, a * 3))
  })
  return [
    paintPart(new TorusGeometry(4.1, 2, 14, 30), HEX.cookie, at(x, base, z, Math.PI / 2)),
    paintPart(new TorusGeometry(4.1, 2.06, 12, 30, Math.PI * 2), glaze, at(x, base + 0.28, z, Math.PI / 2)),
    ...sprinkles,
  ]
}

export const cherry = (x: number, z: number, k: number): BufferGeometry[] => [
  paintPart(new SphereGeometry(2.6 * k, 22, 16), HEX.tomato, at(x, TABLE_Y + 2.5 * k, z)),
  paintPart(new CylinderGeometry(0.13 * k, 0.18 * k, 5 * k, 8), HEX.choco, at(x + 0.9 * k, TABLE_Y + 6.8 * k, z, 0, 0, -0.35)),
]

export const spoon = (x: number, z: number, turn: number): BufferGeometry[] => {
  const spin = new Matrix4().makeRotationY(turn).setPosition(x, TABLE_Y + 0.5, z)
  const place = (m: Matrix4) => spin.clone().multiply(m)
  return [
    paintPart(new SphereGeometry(3.4, 22, 12), HEX.sugar, place(new Matrix4().makeScale(1, 0.24, 1.4))),
    paintPart(new RoundedBoxGeometry(1.1, 0.5, 19, 2, 0.24), HEX.sugar, place(at(0, 0.2, 13))),
  ]
}

export const cookieStack = (x: number, z: number, n: number): BufferGeometry[] =>
  Array.from({ length: n }, (_, i) => {
    const hex = i % 2 ? HEX.cream : HEX.choco
    const r = i % 2 ? 4.4 : 4.9
    return paintPart(new CylinderGeometry(r, r, i % 2 ? 0.8 : 1.3, 26), hex, at(x + Math.sin(i * 2) * 0.4, TABLE_Y + 0.7 + i * 1.05, z))
  })

/** Праздничная свеча с огоньком. */
export const candle = (x: number, z: number, h: number, hex: string): BufferGeometry[] => [
  paintPart(new CylinderGeometry(1.1, 1.1, h, 18), HEX.cream, at(x, TABLE_Y + h / 2, z)),
  ...[0.2, 0.45, 0.7].map((k) => paintPart(new CylinderGeometry(1.14, 1.14, h * 0.1, 18), hex, at(x, TABLE_Y + h * k, z, 0.16))),
  paintPart(new CylinderGeometry(0.12, 0.12, 0.9, 6), HEX.choco, at(x, TABLE_Y + h + 0.4, z)),
  paintPart(lathe([[0, 0], [0.75, 0.9], [0.55, 1.9], [0, 3.4]], 14), '#ffb52e', at(x, TABLE_Y + h + 0.7, z)),
]

/** Профиль ягоды: острый кончик снизу и широкие плечи у хвостика. */
const BERRY: readonly (readonly [number, number])[] = [
  [0, 0], [0.5, 0.18], [1.05, 0.7], [1.6, 1.5], [2.1, 2.5], [2.45, 3.4], [2.55, 4.2], [2.35, 4.9], [1.7, 5.4], [0.8, 5.6], [0, 5.6],
]

/** Клубника стоит на хвостике: зёрнышки по кругу, листья снизу. */
export const strawberry = (x: number, z: number, k: number, turn = 0.5): BufferGeometry[] => {
  const top = TABLE_Y + 6.1 * k
  const seeds = Array.from({ length: 24 }, (_, i) => {
    const row = 2 + (i % 4) * 1.6
    const [r, y] = BERRY[Math.round(row)]!
    const a = turn + i * 2.4
    return paintPart(new SphereGeometry(0.17 * k, 6, 5), HEX.wafer, at(x + Math.cos(a) * r * k, top - y * k, z + Math.sin(a) * r * k))
  })
  return [
    paintPart(lathe(BERRY.map(([r, y]) => [r * k, (5.6 - y) * k] as const).reverse(), 26), HEX.tomato, at(x, top - 5.6 * k, z)),
    paintPart(new ConeGeometry(2.9 * k, 0.9 * k, 7), '#4f8a4a', at(x, TABLE_Y + 0.45 * k, z, 0, turn)),
    ...seeds,
  ]
}

export const cupcake = (x: number, z: number, cream: string): BufferGeometry[] => [
  paintPart(new CylinderGeometry(4.4, 3.3, 4.6, 16), HEX.waferLine, at(x, TABLE_Y + 2.3, z)),
  ...[0, 1, 2].map((i) => paintPart(new TorusGeometry(3.4 - i * 1.1, 1.35, 10, 24), cream, at(x, TABLE_Y + 5 + i * 1.7, z, Math.PI / 2))),
  paintPart(new SphereGeometry(1.2, 16, 12), HEX.tomato, at(x, TABLE_Y + 10.2, z)),
]

export const macarons = (x: number, z: number, colors: readonly string[]): BufferGeometry[] =>
  colors.flatMap((hex, i) => {
    const y = TABLE_Y + 0.9 + i * 2.7
    return [
      paintPart(new CylinderGeometry(3.3, 3.5, 1, 24), hex, at(x + Math.sin(i * 3) * 0.4, y, z)),
      paintPart(new CylinderGeometry(3.1, 3.1, 0.6, 24), HEX.cream, at(x + Math.sin(i * 3) * 0.4, y + 0.75, z)),
      paintPart(new CylinderGeometry(3.2, 3.5, 1, 24), hex, at(x + Math.sin(i * 3) * 0.4, y + 1.45, z)),
    ]
  })

export const bottle = (x: number, z: number, hex: string, cap: string, k = 1): BufferGeometry[] => [
  paintPart(lathe([[0, 0], [3.4 * k, 0], [3.6 * k, 0.6 * k], [3.6 * k, 11 * k], [1.4 * k, 15 * k], [1.4 * k, 19 * k], [0, 19 * k]]), hex, at(x, TABLE_Y, z)),
  paintPart(new CylinderGeometry(1.7 * k, 1.7 * k, 1.6 * k, 18), cap, at(x, TABLE_Y + 19.4 * k, z)),
  paintPart(new CylinderGeometry(3.7 * k, 3.7 * k, 5 * k, 24, 1, true), HEX.cream, at(x, TABLE_Y + 6 * k, z)),
]

/** Лоток яиц. */
export const eggs = (x: number, z: number, n: number): BufferGeometry[] => [
  paintPart(new RoundedBoxGeometry(n * 4.4 + 1, 2.6, 9.6, 2, 0.5), '#b9a79c', at(x, TABLE_Y + 1.3, z)),
  ...Array.from({ length: n * 2 }, (_, i) => {
    const px = x + (Math.floor(i / 2) - (n - 1) / 2) * 4.4
    return paintPart(lathe([[0, 0], [1.5, 0.7], [1.9, 2], [1.4, 3.8], [0, 4.8]], 18), i % 3 ? '#f7dfc8' : '#e9b98f', at(px, TABLE_Y + 1.6, z + (i % 2 ? 2.2 : -2.2)))
  }),
]

/** Головка сыра без одного куска. */
export const cheeseWheel = (x: number, z: number, turn: number): BufferGeometry[] => [
  paintPart(new CylinderGeometry(7, 7, 4.4, 40, 1, false, turn, Math.PI * 1.7), HEX.cheese, at(x, TABLE_Y + 2.2, z)),
  paintPart(new CylinderGeometry(7.1, 7.1, 3.4, 40, 1, true, turn, Math.PI * 1.7), HEX.tomato, at(x, TABLE_Y + 2.2, z)),
]

/** Пакет молока с надписью, нарисованной на холсте. */
export const milkCarton = (): Group => {
  const g = new Group()
  const parts = [
    paintPart(new RoundedBoxGeometry(9, 17, 9, 2, 0.3), HEX.sugar, at(0, 8.5, 0)),
    paintPart(new CylinderGeometry(0.4, 6.36, 4.4, 4, 1), HEX.coral, at(0, 19.1, 0, 0, Math.PI / 4)),
    paintPart(new RoundedBoxGeometry(9.1, 3, 9.1, 2, 0.3), HEX.coral, at(0, 1.6, 0)),
  ]
  g.add(toonModel(mergeParts(parts), 0.09, false).group)
  const label = new Mesh(new PlaneGeometry(8.4, 8.4), new MeshBasicMaterial({ map: milkLabel(), transparent: true }))
  label.position.set(0, 9.6, 4.56)
  g.add(label)
  return g
}

const milkLabel = (): CanvasTexture => {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const ctx = c.getContext('2d')
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  const write = (): void => {
    if (!ctx) return
    const [title, who, whom] = t().milk
    ctx.clearRect(0, 0, 256, 256)
    ctx.fillStyle = '#e8402f'
    ctx.font = '900 54px "Rubik Variable", sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(title ?? '', 128, 96)
    ctx.fillStyle = '#5b2c25'
    ctx.font = '700 25px "Rubik Variable", sans-serif'
    ctx.fillText(who ?? '', 128, 148)
    ctx.fillText(whom ?? '', 128, 180)
    tex.needsUpdate = true
  }
  write()
  onLanguage(write)
  return tex
}
