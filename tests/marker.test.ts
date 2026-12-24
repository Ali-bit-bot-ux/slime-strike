import { describe, expect, it } from 'vitest'
import type { MapId } from '../src/core/map'
import { MAP_IDS } from '../src/core/maps'
import { vec } from '../src/core/vec'
import { getArena } from '../src/core/world'
import { SAFE, needsSign, openBorder, pinToScreen } from '../src/render/marker'

const TAN = Math.tan((72 / 2) * (Math.PI / 180))
const pin = (x: number, y: number, z: number) => pinToScreen(vec(x, y, z), TAN, 16 / 9)

const sign = (id: MapId, x: number, y: number, z: number, moved = false): boolean => {
  const { map } = getArena(id)
  return needsSign(map.throne, vec(x, y + 1.45, z), vec(0, map.throne.crown, 0), moved, map.solids)
}

describe('место значка трона на экране', () => {
  it('корона впереди: значок ровно на ней', () => {
    expect(pin(0, 0, -10)).toEqual({ x: 0, y: 0, moved: false })
    const p = pin(2, 1, -10)
    expect(p.moved).toBe(false)
    expect(p.y).toBeCloseTo(1 / (10 * TAN))
  })

  it('корона ушла вверх под таймер: значок остаётся под ним', () => {
    expect(pin(0, 4.2, -6)).toMatchObject({ x: 0, y: SAFE.top, moved: true })
  })

  it('корона сбоку: значок у нужного края', () => {
    expect(pin(-20, 0, -2)).toMatchObject({ x: -SAFE.x, y: 0, moved: true })
    expect(pin(20, 0, -2)).toMatchObject({ x: SAFE.x, y: 0, moved: true })
  })

  it('корона за спиной: значок с той стороны, куда ближе повернуться', () => {
    expect(pin(3, 1, 10)).toMatchObject({ x: SAFE.x, moved: true })
    expect(pin(-3, 1, 10)).toMatchObject({ x: -SAFE.x, moved: true })
  })

  it('при повороте значок не прыгает, когда корона уходит за спину', () => {
    const at = (deg: number) => pin(10 * Math.sin((deg * Math.PI) / 180), 2, -10 * Math.cos((deg * Math.PI) / 180))
    for (let deg = 0; deg < 170; deg++) {
      const a = at(deg)
      const b = at(deg + 1)
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.2)
    }
  })
})

describe('взгляд вниз с короной за спиной', () => {
  it('значок не прыгает между верхом и низом экрана', () => {
    // Корона в 14 метрах за спиной и на 4 метра выше глаз; наклоняем взгляд от неба до пола.
    const at = (deg: number) => {
      const a = (deg * Math.PI) / 180
      return pin(3, 4 * Math.cos(a) + 14 * Math.sin(a), 14 * Math.cos(a) - 4 * Math.sin(a))
    }
    for (let deg = -85; deg < 85; deg += 0.25) {
      expect(Math.abs(at(deg).y - at(deg + 0.25).y), `наклон ${deg}`).toBeLessThan(0.05)
    }
  })
})

describe('граница трона', () => {
  const total = (id: MapId): number => {
    const { map } = getArena(id)
    return openBorder(map.throne, map.solids).reduce((n, [x0, z0, x1, z1]) => n + Math.hypot(x1 - x0, z1 - z0), 0)
  }

  it('на «Подносе» и в «Холодильнике» светится целиком', () => {
    expect(total('tray')).toBeCloseTo(4 * (4.5 + 4))
    expect(total('fridge')).toBeCloseTo(4 * (5 + 3.4))
  })

  it('на «Торте» не ложится на куски торта: светятся только разрезы', () => {
    expect(total('cake')).toBeCloseTo(10)
  })
})

describe('когда нужен значок трона', () => {
  it('на «Подносе» короны не видно от базы и из-под моста, и там есть значок', () => {
    expect(sign('tray', -19.5, 0, 0)).toBe(true)
    expect(sign('tray', 0, 0, 6.8)).toBe(true)
    expect(sign('tray', 0.9, 0, -8)).toBe(true)
  })

  it('корона на виду: значок не закрывает прицел', () => {
    expect(sign('tray', -14, 0, -5)).toBe(false)
  })

  it('корона над краем экрана: значок есть, даже если её ничто не закрывает', () => {
    expect(sign('tray', -14, 0, -5, true)).toBe(true)
  })

  it.each(MAP_IDS)('карта %s: на самом троне значок не мешает', (id) => {
    const { halfX } = getArena(id).map.throne
    expect(sign(id, 2, 0, 1.5, true)).toBe(false)
    expect(sign(id, halfX + 0.5, 0, 1.5, true)).toBe(true)
  })
})
