import type { Group } from 'three'
import type { ArenaMap, MapId } from '../core/map'
import { getArena } from '../core/world'
import { ArenaMesh } from './arenaMesh'
import { createScenery } from './scenery'
import type { Theme } from './themes'
import { THEMES } from './themes'

/** Карта на экране: сетка арены, всё вокруг неё и свет. */
export interface MapScene {
  readonly map: ArenaMap
  readonly arena: ArenaMesh
  readonly around: Group
  readonly theme: Theme
}

const ready = new Map<MapId, MapScene>()

/** Сцена собирается при первом показе карты, дальше берётся готовой. */
export const mapScene = (id: MapId): MapScene => {
  const hit = ready.get(id)
  if (hit) return hit
  const { map, surfaces } = getArena(id)
  const made: MapScene = { map, arena: new ArenaMesh(map, surfaces), around: createScenery(map), theme: THEMES[id] }
  ready.set(id, made)
  return made
}
