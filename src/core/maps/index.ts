import type { ArenaMap, MapId } from '../map'
import type { MapPlan } from './build'
import { buildMap } from './build'
import { CAKE } from './cake'
import { FRIDGE } from './fridge'
import { TRAY } from './tray'

export const MAP_IDS: readonly MapId[] = ['tray', 'cake', 'fridge']

const PLANS: Readonly<Record<MapId, MapPlan>> = { tray: TRAY, cake: CAKE, fridge: FRIDGE }

export const mapIdOf = (v: unknown): MapId | null => MAP_IDS.find((id) => id === v) ?? null

export const createMap = (id: MapId): ArenaMap => buildMap(PLANS[id])
