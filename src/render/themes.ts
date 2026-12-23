import type { MapId } from '../core/map'
import { HEX } from './palette'

/** Свет и фон карты. */
export interface Theme {
  readonly skyLow: string
  readonly skyHigh: string
  readonly sun: string
  readonly hemiSky: string
  readonly hemiGround: string
  readonly ambient: string
  readonly table: string
  readonly tableDark: string
  /** Насколько видны волокна дерева: у стеклянной полки их нет. */
  readonly grain: number
}

const KITCHEN: Theme = {
  skyLow: HEX.skyLow,
  skyHigh: HEX.skyHigh,
  sun: '#fff1dc',
  hemiSky: '#fff4ee',
  hemiGround: '#eeb0a2',
  ambient: '#ffe8e4',
  table: HEX.table,
  tableDark: HEX.tableDark,
  grain: 1,
}

export const THEMES: Readonly<Record<MapId, Theme>> = {
  tray: KITCHEN,
  // День рождения: розовые стены и тёмный праздничный стол.
  cake: { ...KITCHEN, skyLow: '#ffe3dc', skyHigh: '#ff8a9c', hemiGround: '#f0a6a6', table: '#a4553f', tableDark: '#87402f' },
  // Холодильник: белый свет лампочки и голубые тени.
  fridge: {
    skyLow: '#eaf5f8',
    skyHigh: '#8fc4d6',
    sun: '#fffaf0',
    hemiSky: '#ffffff',
    hemiGround: '#a9ccd9',
    ambient: '#e3f0f5',
    table: '#d5e8ee',
    tableDark: '#b5d3de',
    grain: 0,
  },
}
