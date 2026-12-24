import { Color } from 'three'
import type { Team } from '../core/config'
import type { Look } from '../core/map'

/**
 * Мир тёплый (скатерть, вафли, шоколад), команды — лайм и черника.
 * Эти два цвета больше нигде не используются, поэтому краска читается сразу.
 */
export const TEAM_HEX: Readonly<Record<Team, string>> = { 1: '#a6ee00', 2: '#6a35ff' }
export const TEAM_DARK: Readonly<Record<Team, string>> = { 1: '#5f9c00', 2: '#3d15b8' }
export const TEAM_LIGHT: Readonly<Record<Team, string>> = { 1: '#d8ff6b', 2: '#a98bff' }

export const INK = '#2b1220'
export const HEX = {
  cream: '#fbeedd',
  check: '#f3cdb8',
  wafer: '#f2b75c',
  waferLine: '#cf8a35',
  choco: '#84493a',
  chocoLine: '#5b2c25',
  sugar: '#fff7f2',
  sugarLine: '#e8cfd0',
  board: '#e3a468',
  boardLine: '#b97a45',
  cookie: '#ecc389',
  chip: '#5d3428',
  cream2: '#ffd3d8',
  cream2Line: '#ffb0bd',
  sponge: '#f0c178',
  jam: '#d8344a',
  frost: '#dbe9ef',
  frostLine: '#aecbd8',
  cheese: '#ffc145',
  cheeseHole: '#dd9022',
  glass: '#b9dde6',
  glassLine: '#7db4c4',
  coral: '#ff6b4a',
  gold: '#ffb31a',
  rose: '#ff8fa3',
  tomato: '#e8402f',
  skyLow: '#ffe9cf',
  skyHigh: '#ff9d86',
  table: '#c97b4a',
  tableDark: '#a95f36',
} as const

/** Основной цвет каждого материала: для шейдера арены и плана карты в меню. */
export const LOOK_HEX: Readonly<Record<Look, string>> = {
  cloth: HEX.cream,
  wafer: HEX.wafer,
  choco: HEX.choco,
  sugar: HEX.sugar,
  board: HEX.board,
  cookie: HEX.cookie,
  cream: HEX.cream2,
  sponge: HEX.sponge,
  frost: HEX.frost,
  cheese: HEX.cheese,
  glass: HEX.glass,
}

/** Трон, на котором никто не сидит. Золото видно и на розовом небе «Подноса», где красная корона терялась. */
export const THRONE_FREE = HEX.gold

export const color = (hex: string): Color => new Color(hex)
