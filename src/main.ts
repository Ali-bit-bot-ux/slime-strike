import './ui/styles.css'
import { Game } from './app/game'
import { language, onLanguage, setLanguage, t } from './i18n'
import { messageScreen } from './ui/screens'
import { loadSettings } from './ui/settings'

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
  const tellPage = (): void => void (document.documentElement.lang = language())
  setLanguage(loadSettings().lang)
  onLanguage(tellPage)
  tellPage()
  await loadFont()
  try {
    const game = new Game(byId('game') as HTMLCanvasElement, byId('hud'), ui)
    game.start()
    if (import.meta.env.DEV) Object.assign(window, { __slime: game })
  } catch (error) {
    console.error('Игра не запустилась:', error)
    ui.replaceChildren(
      messageScreen(t().crash, t().crash.reload, () => location.reload()),
    )
  }
}

void boot()
