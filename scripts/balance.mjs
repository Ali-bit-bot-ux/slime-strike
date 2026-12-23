/*
 * Прогон матчей ботов без графики: видно баланс оружия, площадь и темп.
 * Запуск: node scripts/balance.mjs [размер команды] [матчей] [сложность] [карта] [режим]
 */
import { availableParallelism } from 'node:os'
import { fileURLToPath } from 'node:url'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { build } from 'vite'

const [size = '3', count = '12', level = 'normal', map = 'tray', mode = 'paint'] = process.argv.slice(2)
const teamSize = Number(size)

const bundle = async () => {
  const out = fileURLToPath(new URL(`../node_modules/.balance/${map}-${mode}-${size}/`, import.meta.url))
  await build({
    logLevel: 'error',
    configFile: false,
    build: { outDir: out, emptyOutDir: true, minify: false, lib: { entry: 'src/core/simulate.ts', formats: ['es'], fileName: 'simulate' } },
  })
  return new URL(`../node_modules/.balance/${map}-${mode}-${size}/simulate.js`, import.meta.url).href
}

const play = async () => {
  const { simulateMatch } = await import(workerData.url)
  parentPort.on('message', (seed) => parentPort.postMessage(simulateMatch(workerData.size, workerData.level, seed, workerData.rules)))
}

const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length

const report = (all) => {
  const pct = (v) => `${(v * 100).toFixed(1)}%`
  process.stdout.write(`матчей ${all.length}, ${size} на ${size}, боты ${level}, карта ${map}, режим ${mode}\n`)
  if (mode !== 'paint') {
    const wins = (team) => all.filter((m) => m.score[team] > m.score[team === 'lime' ? 'berry' : 'lime']).length
    const early = all.filter((m) => Math.max(m.score.lime, m.score.berry) >= m.score.goal - 1e-6).length
    process.stdout.write(`очки ${mean(all.map((m) => m.score.lime)).toFixed(1)} : ${mean(all.map((m) => m.score.berry)).toFixed(1)}, побед ${wins('lime')} : ${wins('berry')}, `)
    process.stdout.write(`длится ${mean(all.map((m) => m.seconds)).toFixed(0)} с, до цели ${early} из ${all.length}, трон сменил хозяина ${mean(all.map((m) => m.turns)).toFixed(1)}\n`)
  }
  process.stdout.write(`лайм ${pct(mean(all.map((m) => m.lime)))}  черника ${pct(mean(all.map((m) => m.berry)))}  побед лайма ${all.filter((m) => m.lime > m.berry).length}\n`)
  process.stdout.write(`выбито за матч ${mean(all.map((m) => m.kills)).toFixed(1)}, доля времени слизью ${pct(mean(all.map((m) => m.slimeShare)))}\n`)
  for (const w of [0, 1, 2]) {
    const part = all.map((m) => m.weapons[w])
    const sum = (k) => part.reduce((a, b) => a + b[k], 0)
    const time = sum('time') || 1
    process.stdout.write(`оружие ${w + 1}: выбито/мин ${((sum('kills') / time) * 60).toFixed(2)}, краска м²/мин ${((sum('painted') / time) * 60).toFixed(1)}, доля времени ${pct(time / all.reduce((a, m) => a + m.weapons.reduce((x, y) => x + y.time, 0), 0))}\n`)
  }
}

const main = async () => {
  const url = await bundle()
  const { goalFor } = await import(url)
  const rules = { map, mode, goal: goalFor(mode, teamSize) }
  const total = Number(count)
  // THREADS=4 — если компьютер занят другим.
  const threads = Math.min(total, Number(process.env.THREADS) || Math.max(1, availableParallelism() - 2))
  const results = []
  let next = 0
  await Promise.all(Array.from({ length: threads }, () => new Promise((done, fail) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { url, size: teamSize, level, rules } })
    const feed = () => (next < total ? w.postMessage(++next) : void w.terminate().then(done))
    w.on('message', (m) => { results.push(m); feed() })
    w.on('error', fail)
    feed()
  })))
  report(results)
}

await (isMainThread ? main() : play())
