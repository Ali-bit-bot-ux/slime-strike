import { afterEach, describe, expect, it, vi } from 'vitest'
import { ResolutionGovernor } from '../src/render/resolution'

const start = (frameMs: (ratio: number) => number) => {
  vi.stubGlobal('window', { devicePixelRatio: 1 })
  let ratio = 0
  const g = new ResolutionGovernor((r) => (ratio = r))
  let now = 1000
  return {
    run(seconds: number) {
      const end = now + seconds * 1000
      while (now < end) g.tick((now += frameMs(ratio)))
      return ratio
    },
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('подстройка разрешения', () => {
  it('на быстрой видеокарте ничего не меняет', () => {
    expect(start(() => 16.7).run(20)).toBe(1)
  })

  it('на медленной снижает, пока не получится 60 FPS', () => {
    const ratio = start((r) => Math.max(16.7, 30 * r * r)).run(30)
    expect(ratio).toBeLessThan(0.85)
    expect(ratio).toBeGreaterThanOrEqual(0.6)
  })

  it('на мониторе 50 Гц возвращает чёткость и больше не трогает', () => {
    expect(start(() => 20).run(30)).toBe(1)
  })
})
