import { describe, expect, it } from 'vitest'
import { BERRY, LIME } from '../src/core/config'
import { PaintField, makeStamp } from '../src/core/paint'
import { createRng } from '../src/core/rng'
import { vec } from '../src/core/vec'
import { getArena } from '../src/core/world'

const { map, surfaces } = getArena()
const field = () => new PaintField(surfaces, map)

describe('краска', () => {
  it('красит пол и учитывает площадь', () => {
    const p = field()
    const gained = p.stamp(makeStamp(vec(-19, 0, 0), 1, 3, LIME))
    expect(gained).toBeGreaterThan(80)
    expect(p.coverage().lime).toBeCloseTo(gained / p.coverage().total)
    expect(p.coverage().berry).toBe(0)
    expect(p.sampleTop(0, vec(-19, 0, 0))).toBe(LIME)
  })

  it('перекрашивает чужое: площадь переходит, а не складывается', () => {
    const p = field()
    p.stamp(makeStamp(vec(-19, 0, 0), 1, 3, LIME))
    p.stamp(makeStamp(vec(-19, 0, 0), 1, 3, BERRY))
    expect(p.coverage().lime).toBe(0)
    expect(p.coverage().berry).toBeGreaterThan(0)
    expect(p.stamp(makeStamp(vec(-19, 0, 0), 1, 3, BERRY))).toBe(0)
  })

  it('красит стену, но стена не идёт в счёт', () => {
    const p = field()
    const gained = p.stamp(makeStamp(vec(-16.52, 1.5, 0), 0.6, 1, LIME))
    expect(gained).toBe(0)
    const wall = surfaces.list.find((s) => s.look === 'choco' && s.face === 1 && s.origin.x === -16.5)!
    expect(p.samplePoint(wall.id, vec(-16.5, 1.5, 0))).toBe(LIME)
  })

  it('не считает клетки пола под укрытиями', () => {
    const p = field()
    expect(p.stamp(makeStamp(vec(-10.5, 0, 6.1), 0.5, 1, LIME))).toBe(0)
  })

  it('даёт одинаковый результат для одинаковых клякс', () => {
    const a = field()
    const b = field()
    const rng = createRng(5)
    for (let i = 0; i < 300; i++) {
      const s = makeStamp(vec(rng() * 40 - 20, rng() * 3, rng() * 28 - 14), 0.3 + rng() * 1.5, i, rng() < 0.5 ? LIME : BERRY)
      a.stamp(s)
      b.stamp(JSON.parse(JSON.stringify(s)))
    }
    expect(a.hash()).toBe(b.hash())
    expect(a.coverage()).toEqual(b.coverage())
  })

  it('передаёт снимок опоздавшему: хеш и счёт совпадают', () => {
    const a = field()
    const rng = createRng(9)
    for (let i = 0; i < 500; i++) {
      a.stamp(makeStamp(vec(rng() * 40 - 20, 0, rng() * 28 - 14), 0.4 + rng(), i, rng() < 0.5 ? LIME : BERRY))
    }
    const data = a.encode()
    const b = field()
    expect(b.load(data)).toBe(true)
    expect(b.hash()).toBe(a.hash())
    expect(b.coverage()).toEqual(a.coverage())
    expect(data.length).toBeLessThan(a.cells.length / 4)
  })

  it('отвергает испорченный снимок и не меняет поле', () => {
    const a = field()
    a.stamp(makeStamp(vec(0, 0, 0), 1, 1, LIME))
    const before = a.hash()
    expect(a.load(Uint8Array.from([1, 2, 3]))).toBe(false)
    expect(a.load(Uint8Array.from([0xff, 0xff, 0xff]))).toBe(false)
    expect(a.load(new Uint8Array(0))).toBe(false)
    expect(a.hash()).toBe(before)
  })

  it('сообщает изменённые строки один раз', () => {
    const p = field()
    expect(p.takeDirty()).toBeNull()
    p.stamp(makeStamp(vec(0, 0, 0), 1, 1, LIME))
    const d = p.takeDirty()!
    expect(d.to).toBeGreaterThanOrEqual(d.from)
    expect(p.takeDirty()).toBeNull()
  })

  it('очищается', () => {
    const p = field()
    p.stamp(makeStamp(vec(0, 0, 0), 2, 1, LIME))
    p.clear()
    expect(p.coverage().lime).toBe(0)
    expect(p.hash()).toBe(field().hash())
  })
})
