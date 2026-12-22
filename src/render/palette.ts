import { Color } from 'three'
import type { Team } from '../core/config'

/**
 * Мир тёплый (скатерть, вафли, шоколад), команды — лайм и черника.
 * Эти два цвета больше нигде не используются, поэтому краска читается сразу.
 */
export const TEAM_HEX: Readonly<Record<Team, string>> = { 1: '#a6ee00', 2: '#6a35ff' }
export const TEAM_DARK: Readonly<Record<Team, string>> = { 1: '#5f9c00', 2: '#3d15b8' }
export const TEAM_LIGHT: Readonly<Record<Team, string>> = { 1: '#d8ff6b', 2: '#a98bff' }
export const TEAM_NAME: Readonly<Record<Team, string>> = { 1: 'Лайм', 2: 'Черника' }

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
  coral: '#ff6b4a',
  rose: '#ff8fa3',
  tomato: '#e8402f',
  skyLow: '#ffe9cf',
  skyHigh: '#ff9d86',
  table: '#c97b4a',
  tableDark: '#a95f36',
} as const

export const color = (hex: string): Color => new Color(hex)
