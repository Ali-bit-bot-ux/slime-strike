import './ui/styles.css'
import { Game } from './app/game'
import { messageScreen } from './ui/screens'

const byId = (id: string): HTMLElement => {
  const el = document.getElementById(id)
  if (!el) throw new Error(`В странице нет элемента #${id}`)
  return el
}

/** Шрифт нужен до старта: им рисуются имена и надписи на холсте. */
const loadFont = async (): Promise<void> => {
  const load = Promise.all(['900 40px "Rubik Variable"', '700 20px "Rubik Variable"'].map((f) => document.fonts.load(f, 'Жж Sl')))
  await Promise.race([load, new Promise((r) => setTimeout(r, 2500))]).catch(() => undefined)
}

const boot = async (): Promise<void> => {
  const ui = byId('ui')
  await loadFont()
  try {
    const game = new Game(byId('game') as HTMLCanvasElement, byId('hud'), ui)
    game.start()
    if (import.meta.env.DEV) Object.assign(window, { __slime: game })
  } catch (error) {
    console.error('Игра не запустилась:', error)
    ui.replaceChildren(
      messageScreen(
        'Не получилось запустить 3D',
        'Браузер не дал доступ к WebGL 2. Обновите его или включите аппаратное ускорение в настройках, затем перезагрузите страницу.',
        'Перезагрузить',
        () => location.reload(),
      ),
    )
  }
}

void boot()
