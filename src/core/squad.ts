import type { Actor, PlayerInput } from './actor'
import type { Difficulty } from './bot'
import { BotBrain, SKILLS } from './bot'
import type { Team } from './config'
import { TEAMS } from './config'
import type { NavGraph } from './nav'
import { buildNav } from './nav'
import { createRng } from './rng'
import type { WeaponId } from './weapons'
import type { World } from './world'
import { getArena } from './world'

const NAMES: readonly string[] = [
  'Желатиныч',
  'Холодец',
  'Кисель Петрович',
  'Мармеладыч',
  'Пудинг',
  'Студень',
  'Клякса Ивановна',
  'Рахат Лукумыч',
  'Заливной',
  'Тянучка',
  'Бланманже',
  'Повидло',
]

let sharedNav: NavGraph | null = null
const getNav = (): NavGraph => (sharedNav ??= buildNav(getArena().map))

/** Далеко от номеров людей, чтобы бот не занял чужое место. */
const BOT_ID_FROM = 500000

/** Отряд ботов: заполняет пустые места и управляет каждым. */
export class BotSquad {
  private readonly brains = new Map<number, BotBrain>()
  private readonly world: World
  private readonly difficulty: Difficulty
  private readonly seed: number
  private nextId = BOT_ID_FROM

  constructor(world: World, difficulty: Difficulty, seed: number) {
    this.world = world
    this.difficulty = difficulty
    this.seed = seed
  }

  /** Добирает ботов, пока в каждой команде не станет teamSize игроков. */
  fill(teamSize: number): void {
    for (const team of TEAMS) {
      while (this.world.teamCount(team) < teamSize) this.add(team)
    }
  }

  private add(team: Team): void {
    const id = this.nextId++
    const n = id - BOT_ID_FROM
    const used = new Set(this.world.actors.map((a) => a.name))
    const shift = this.seed % NAMES.length
    const name = NAMES.map((_, i) => NAMES[(i + shift + n) % NAMES.length]!).find((x) => !used.has(x)) ?? `Бот ${n + 1}`
    const inTeam = this.world.teamCount(team, 'bot')
    const weapon = ([0, 1, 2] as const)[(inTeam + this.seed) % 3] as WeaponId
    this.brains.set(id, new BotBrain(getNav(), SKILLS[this.difficulty], weapon, createRng(this.seed * 31 + id)))
    this.world.addActor(id, name, team, 'bot')
  }

  /** Убирает одного бота команды, чтобы освободить место человеку. */
  release(team: Team): boolean {
    const bot = this.world.actors.find((a) => a.team === team && a.control === 'bot')
    if (!bot) return false
    this.brains.delete(bot.id)
    this.world.removeActor(bot.id)
    return true
  }

  input(a: Actor, dt: number): PlayerInput {
    const brain = this.brains.get(a.id)!
    const mates = this.world.actors
      .filter((o) => o.team === a.team && o.id !== a.id)
      .map((o) => this.brains.get(o.id)?.goal ?? -1)
    return brain.think(this.world, a, dt, mates)
  }
}
