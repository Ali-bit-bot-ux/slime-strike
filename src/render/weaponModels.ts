import type { BufferGeometry, Group } from 'three'
import {
  CapsuleGeometry,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  Matrix4,
  Mesh,
  MeshToonMaterial,
  SphereGeometry,
  TorusGeometry,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { Team } from '../core/config'
import type { WeaponId } from '../core/weapons'
import { HEX, TEAM_HEX } from './palette'
import { TOON_RAMP, mergeParts, paintPart, toonModel } from './toon'

const at = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): Matrix4 =>
  new Matrix4().makeRotationFromEuler(new Euler(rx, ry, rz)).setPosition(x, y, z)

const FORWARD = Math.PI / 2
const rbox = (w: number, h: number, d: number, r = 0.02) => new RoundedBoxGeometry(w, h, d, 2, r)
const tube = (r1: number, r2: number, len: number, seg = 14) => new CylinderGeometry(r1, r2, len, seg)

export interface WeaponModel {
  readonly group: Group
  /** Краска в баке: уровень показывает, сколько осталось. */
  readonly liquid: Mesh
  /** Точка дула в координатах модели (ствол смотрит в -Z). */
  readonly muzzleZ: number
}

interface Blueprint {
  readonly parts: readonly BufferGeometry[]
  readonly tank: BufferGeometry
  readonly tankAt: readonly [number, number, number]
  readonly muzzleZ: number
}

/** Плюйкалаш: игрушечный автомат с банкой варенья вместо магазина. */
const rifle = (): Blueprint => ({
  parts: [
    paintPart(rbox(0.09, 0.12, 0.42), HEX.coral, at(0, 0, 0)),
    paintPart(rbox(0.07, 0.05, 0.3), HEX.cream, at(0, 0.075, -0.03)),
    paintPart(tube(0.028, 0.032, 0.3), HEX.cream, at(0, 0.02, -0.34, FORWARD)),
    paintPart(new TorusGeometry(0.036, 0.014, 8, 16), HEX.tomato, at(0, 0.02, -0.49)),
    paintPart(rbox(0.06, 0.15, 0.075), HEX.choco, at(0, -0.12, 0.1, 0.3)),
    paintPart(rbox(0.065, 0.11, 0.18), HEX.tomato, at(0, -0.02, 0.27, -0.12)),
    paintPart(rbox(0.02, 0.05, 0.02, 0.006), HEX.tomato, at(0, 0.12, -0.15)),
    paintPart(tube(0.062, 0.062, 0.03), HEX.tomato, at(0, -0.075, -0.1)),
    paintPart(tube(0.05, 0.045, 0.02), HEX.cream, at(0, -0.225, -0.1)),
  ],
  tank: tube(0.055, 0.05, 0.13),
  tankAt: [0, -0.15, -0.1],
  muzzleZ: -0.52,
})

/** Бабахалка: воронка от мясорубки и бутылка кетчупа. */
const shotgun = (): Blueprint => ({
  parts: [
    paintPart(tube(0.055, 0.055, 0.36), HEX.wafer, at(0, 0.01, -0.12, FORWARD)),
    paintPart(new ConeGeometry(0.13, 0.2, 18, 1, true), HEX.cream, at(0, 0.01, -0.36, FORWARD)),
    paintPart(new TorusGeometry(0.13, 0.018, 8, 22), HEX.tomato, at(0, 0.01, -0.46)),
    paintPart(new TorusGeometry(0.06, 0.016, 8, 18), HEX.tomato, at(0, 0.01, -0.2)),
    paintPart(rbox(0.09, 0.075, 0.16), HEX.choco, at(0, -0.055, -0.14)),
    paintPart(rbox(0.075, 0.12, 0.26, 0.03), HEX.choco, at(0, -0.045, 0.2, -0.2)),
    paintPart(rbox(0.055, 0.12, 0.06), HEX.choco, at(0, -0.12, 0.08, 0.35)),
    paintPart(tube(0.026, 0.03, 0.05), HEX.tomato, at(0, 0.2, 0.0)),
  ],
  tank: new CapsuleGeometry(0.05, 0.07, 6, 14),
  tankAt: [0, 0.115, 0],
  muzzleZ: -0.48,
})

/** Соломинка: коктейльная трубочка на пакетике сока. */
const sniper = (): Blueprint => {
  const stripes = Array.from({ length: 6 }, (_, i) =>
    paintPart(tube(0.027, 0.027, 0.045, 12), HEX.tomato, at(0, 0.035, -0.24 - i * 0.115, FORWARD)),
  )
  return {
    parts: [
      paintPart(tube(0.022, 0.022, 0.82, 12), HEX.sugar, at(0, 0.035, -0.5, FORWARD)),
      ...stripes,
      paintPart(rbox(0.1, 0.13, 0.28), HEX.rose, at(0, 0, 0.02)),
      paintPart(rbox(0.105, 0.035, 0.285), HEX.cream, at(0, 0.02, 0.02)),
      paintPart(tube(0.035, 0.028, 0.16), HEX.choco, at(0, 0.115, -0.02, FORWARD)),
      paintPart(tube(0.045, 0.045, 0.03), HEX.tomato, at(0, 0.115, -0.11, FORWARD)),
      paintPart(rbox(0.06, 0.14, 0.07), HEX.choco, at(0, -0.12, 0.08, 0.3)),
      paintPart(rbox(0.06, 0.1, 0.22, 0.03), HEX.choco, at(0, -0.03, 0.26, -0.12)),
    ],
    tank: new SphereGeometry(0.058, 16, 12),
    tankAt: [0, -0.09, -0.09],
    muzzleZ: -0.92,
  }
}

const BUILDERS = [rifle, shotgun, sniper] as const
const geometryCache = new Map<WeaponId, { readonly geo: BufferGeometry; readonly plan: Blueprint }>()

const blueprint = (id: WeaponId): { readonly geo: BufferGeometry; readonly plan: Blueprint } => {
  const hit = geometryCache.get(id)
  if (hit) return hit
  const plan = BUILDERS[id]()
  const made = { geo: mergeParts(plan.parts), plan }
  geometryCache.set(id, made)
  return made
}

const liquidCache = new Map<Team, MeshToonMaterial>()
const liquidMaterial = (team: Team): MeshToonMaterial => {
  const hit = liquidCache.get(team)
  if (hit) return hit
  const made = new MeshToonMaterial({ color: TEAM_HEX[team], gradientMap: TOON_RAMP, emissive: TEAM_HEX[team], emissiveIntensity: 0.25 })
  liquidCache.set(team, made)
  return made
}

export const createWeaponModel = (id: WeaponId, team: Team, outline = 0.007): WeaponModel => {
  const { geo, plan } = blueprint(id)
  const { group } = toonModel(geo, outline)
  const liquid = new Mesh(plan.tank, liquidMaterial(team))
  liquid.position.set(...plan.tankAt)
  group.add(liquid)
  return { group, liquid, muzzleZ: plan.muzzleZ }
}
