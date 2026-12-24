import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'

/** Настоящий Chrome с видеокартой: так видно честный FPS и работает захват мыши. */
export const launch = async ({ width = 1280, height = 720, locale = 'ru-RU' } = {}) => {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'],
  })
  const context = await browser.newContext({ viewport: { width, height }, locale })
  return { browser, context }
}

/** Страница, которая копит ошибки и предупреждения консоли. */
export const openPage = async (context, url, log = []) => {
  const page = await context.newPage()
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && log.push(`${m.type()}: ${m.text()}`))
  page.on('pageerror', (e) => log.push(`pageerror: ${e.message}`))
  await page.goto(url)
  await page.waitForSelector('.logo, .panel')
  return page
}

export const shotDir = (name) => {
  const dir = process.env.SHOTS ?? 'shots'
  mkdirSync(dir, { recursive: true })
  return `${dir}/${name}.png`
}

export const state = (page) =>
  page.evaluate(() => {
    const d = window.__slime.debug
    const s = d.frame.self
    return {
      phase: d.frame.phase,
      left: +d.frame.phaseLeft.toFixed(1),
      pos: [s.move.pos.x, s.move.pos.y, s.move.pos.z].map((v) => +v.toFixed(2)),
      form: s.move.form,
      hp: Math.round(s.hp),
      alive: s.alive,
      mag: s.weapon.mag.map(Math.floor),
      cover: [d.frame.coverage.lime, d.frame.coverage.berry].map((v) => +(v * 100).toFixed(1)),
      paint: d.frame.paint.hash(),
      locked: d.input.locked,
      ...d.view.stats,
    }
  })

/** Средний и худший FPS за несколько секунд. */
export const measureFps = (page, seconds = 4) =>
  page.evaluate(
    (ms) =>
      new Promise((done) => {
        const times = []
        let last = performance.now()
        const end = last + ms
        const tick = (now) => {
          times.push(now - last)
          last = now
          if (now < end) requestAnimationFrame(tick)
          else {
            const sorted = [...times].sort((a, b) => a - b)
            const mean = times.reduce((a, b) => a + b, 0) / times.length
            done({ fps: +(1000 / mean).toFixed(1), p99ms: +sorted[Math.floor(sorted.length * 0.99)].toFixed(1), frames: times.length })
          }
        }
        requestAnimationFrame(tick)
      }),
    seconds * 1000,
  )
