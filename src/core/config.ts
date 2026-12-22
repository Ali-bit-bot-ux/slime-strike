/** Команды. Те же числа хранятся в клетках краски, 0 — чисто. */
export type Team = 1 | 2
export const LIME: Team = 1
export const BERRY: Team = 2
export const TEAMS: readonly Team[] = [LIME, BERRY]
export const enemyOf = (t: Team): Team => (t === LIME ? BERRY : LIME)

export const MAX_STEP = 1 / 60

export const PLAYER = {
  half: 0.35,
  height: 1.7,
  slimeHeight: 0.6,
  eye: 1.45,
  slimeEye: 0.45,
  stepGround: 0.42,
  stepAir: 0.25,
  gravity: 20,
  jumpSpeed: 7.1,
  slimeJumpSpeed: 7.9,
  runSpeed: 5.8,
  slimeSpeed: 9.4,
  climbSpeed: 6.2,
  enemyPaintFactor: 0.5,
  enemyPaintJumpFactor: 0.75,
  exitFactor: 0.6,
  groundAccel: 70,
  groundFriction: 55,
  airAccel: 18,
  maxFall: 24,
  maxHp: 100,
} as const

export const SLIME = {
  /** Время выхода: стрелять нельзя, попасть можно. */
  exitTime: 0.3,
  /** Сколько можно лететь слизью после прыжка. */
  airGrace: 0.8,
  /** За сколько секунд в слизи полностью пополняются патроны. */
  refillTime: 2.4,
  ejectPop: 4.6,
} as const

export const MATCH = {
  countdown: 3,
  duration: 180,
  respawnDelay: 3,
  spawnProtect: 1.5,
  minTeam: 1,
  maxTeam: 3,
  regenDelay: 4,
  regenRate: 18,
  slimeRegenDelay: 1.2,
  slimeRegenRate: 40,
} as const

export const PAINT = {
  cell: 0.125,
  atlasWidth: 512,
  /** Координаты кляксы квантуются до 1/32 м, чтобы у всех были одни и те же числа. */
  quant: 32,
  /** Самая большая честная клякса — 2,3 м. */
  maxRadius: 2.5,
} as const
