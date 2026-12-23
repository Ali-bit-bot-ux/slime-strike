/*
 * Полный матч в готовой сборке: от меню до экрана победы, только мышью и клавишами.
 * Запуск: node scripts/full-match.mjs http://localhost:5198/ [page|frame] [карта] [режим]
 */
import { launch, shotDir } from './browser.mjs'

const [url = 'http://localhost:5198/', mode = 'page', map = 'Поднос', rules = 'Закрась всё'] = process.argv.slice(2)
const tag = `${mode}-${map}-${rules}`.replaceAll(' ', '-')
/** Самый долгий режим идёт четыре минуты. */
const LONGEST = 275000
const say = (...a) => process.stdout.write(`${a.join(' ')}\n`)
const log = []
const { browser, context } = await launch()
const page = await context.newPage()
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && log.push(`${m.type()}: ${m.text()}`))
page.on('pageerror', (e) => log.push(`pageerror: ${e.message}`))
page.on('requestfailed', (r) => log.push(`не загрузилось: ${r.url()}`))
page.on('response', (r) => r.status() >= 400 && log.push(`${r.status()}: ${r.url()}`))
await page.goto(url)
const ui = mode === 'frame' ? page.frameLocator('#game') : page
await ui.locator('.logo').waitFor()
await ui.getByText('Играть с ботами').click()
await ui.getByRole('button', { name: rules }).click()
await ui.getByRole('button', { name: map }).click()
await ui.getByText('3 на 3').click()
await ui.getByText('В бой').click()
const started = Date.now()
await page.waitForTimeout(3200)

const text = (sel) => ui.locator(sel).first().textContent()
await page.mouse.move(640, 360)
await page.keyboard.down('w')
let x = 640
let turn = 0
/** Простой игрок: бежит, водит мышью, стреляет, меняет оружие, ныряет и прыгает. */
while (!(await ui.locator('.result').count())) {
  if (Date.now() - started > LONGEST) throw new Error('Матч не закончился вовремя')
  turn++
  x += (turn % 7 < 4 ? 1 : -1) * 150
  await page.mouse.down()
  await page.mouse.move(x, 360 + (turn % 3) * 30, { steps: 5 })
  await page.waitForTimeout(700)
  await page.mouse.up()
  if (turn % 9 === 0) await page.keyboard.press(String(1 + ((turn / 9) % 3)))
  if (turn % 4 === 0) await page.keyboard.press('Space')
  if (turn % 5 === 0) {
    await page.keyboard.down('Shift')
    await page.waitForTimeout(900)
    await page.keyboard.up('Shift')
  }
  if (turn % 30 === 0 && (await ui.locator('.timer').isVisible())) {
    say(`осталось ${await text('.timer')}, счёт ${await text('.pct.lime')} / ${await text('.pct.berry')}`)
    await page.screenshot({ path: shotDir(`match-${tag}-${turn}`) })
  }
}
await page.keyboard.up('w')
await page.waitForTimeout(2000)
await page.screenshot({ path: shotDir(`match-${tag}-result`) })
say(`итог: ${await text('.result')}. ${await text('.panel p')} Матч занял ${Math.round((Date.now() - started) / 1000)} с`)
say(`свой счёт: ${(await ui.locator('tr.me td').allTextContents()).join(' | ')}`)
await ui.getByText('Выйти в меню').click()
await ui.locator('.logo').waitFor()
say(`вернулись в меню, ошибок в консоли: ${log.length}`, log.join('\n'))
await browser.close()
if (log.length) process.exitCode = 1
