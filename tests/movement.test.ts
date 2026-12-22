import { describe, expect, it } from 'vitest'
import { BERRY, LIME, PLAYER, SLIME } from '../src/core/config'
import { isSubmerged } from '../src/core/movement'
import { distanceXZ, vec } from '../src/core/vec'
import { DT, FACE_EAST, FACE_NORTH, input, makeEnv, paintAt, run, standAt } from './helpers'

const speedOf = (s: { vel: { x: number; z: number } }) => Math.hypot(s.vel.x, s.vel.z)

describe('ходьба', () => {
  it('разгоняется до скорости бега и останавливается', () => {
    const env = makeEnv()
    const go = run(standAt(-19, 0, 8), input({ forward: 1, yaw: FACE_EAST }), 0.5, env)
    expect(speedOf(go.state)).toBeCloseTo(PLAYER.runSpeed, 3)
    expect(go.state.pos.x).toBeGreaterThan(-17)
    const stop = run(go.state, input(), 0.3, env)
    expect(speedOf(stop.state)).toBe(0)
  })

  it('не ускоряется по диагонали', () => {
    const r = run(standAt(-19, 0, 8), input({ forward: 1, strafe: 1, yaw: FACE_EAST }), 0.4, makeEnv())
    expect(speedOf(r.state)).toBeCloseTo(PLAYER.runSpeed, 3)
  })

  it('прыгает примерно на 1,25 м и приземляется при любом FPS', () => {
    for (const dt of [1 / 60, 1 / 144]) {
      const r = run(standAt(-19, 0, 8), (t) => input({ jump: t < 0.02 }), 1, makeEnv(), dt)
      const top = Math.max(...r.path.map((s) => s.pos.y))
      expect(top).toBeGreaterThan(1.2)
      expect(top).toBeLessThan(1.32)
      expect(r.state.pos.y).toBe(0)
      expect(r.events).toContain('jump')
      expect(r.events).toContain('land')
    }
  })

  it('упирается в стену и не проходит насквозь', () => {
    const r = run(standAt(-19, 0, 0), input({ forward: 1, yaw: FACE_EAST }), 2, makeEnv())
    expect(r.state.pos.x).toBeLessThanOrEqual(-16.5 - PLAYER.half)
  })

  it('поднимается по скату на второй ярус и спускается без отрыва', () => {
    const env = makeEnv()
    const up = run(standAt(-13.5, 0, -13.5), input({ forward: 1, yaw: FACE_EAST }), 2, env)
    expect(up.state.pos.y).toBeCloseTo(3)
    expect(up.path.every((s) => s.grounded)).toBe(true)
    const down = run(up.state, input({ forward: 1, yaw: -FACE_EAST }), 2.2, env)
    expect(down.state.pos.y).toBe(0)
    expect(down.path.every((s) => s.grounded)).toBe(true)
  })

  it('не выходит за борта даже прыжками', () => {
    const r = run(standAt(-20, 0, 8), input({ forward: 1, jump: true, yaw: -FACE_EAST }), 4, makeEnv())
    expect(r.state.pos.x).toBeGreaterThanOrEqual(-22 + PLAYER.half)
  })

  it('проходит под мостом и стоит на нём', () => {
    const env = makeEnv()
    const under = run(standAt(-4, 0, 0), input({ forward: 1, yaw: FACE_EAST }), 1, env)
    expect(under.state.pos.x).toBeGreaterThan(0)
    expect(under.state.pos.y).toBe(0)
    const on = run(standAt(0, 3, 0), input(), 0.5, env)
    expect(on.state.pos.y).toBe(3)
  })

  it('замедляется на чужой краске', () => {
    const env = makeEnv()
    for (let x = -20; x < -10; x++) paintAt(env, vec(x, 0, 8), 1.6, BERRY)
    const r = run(standAt(-19, 0, 8), input({ forward: 1, yaw: FACE_EAST }), 0.6, env)
    expect(r.state.footing).toBe('enemy')
    expect(speedOf(r.state)).toBeCloseTo(PLAYER.runSpeed * PLAYER.enemyPaintFactor, 3)
  })
})

describe('слизь', () => {
  const paintedLane = (team = LIME) => {
    const env = makeEnv(LIME)
    for (let x = -20; x < -8; x++) paintAt(env, vec(x, 0, 9), 1.8, team)
    return env
  }

  it('не включается на голом полу и на чужой краске', () => {
    expect(run(standAt(-19, 0, 9), input({ slime: true }), 0.3, makeEnv()).state.form).toBe('human')
    expect(run(standAt(-19, 0, 9), input({ slime: true }), 0.3, paintedLane(BERRY)).state.form).toBe('human')
  })

  it('на своей краске прячется и плывёт быстрее бега', () => {
    const r = run(standAt(-19, 0, 9), input({ slime: true, forward: 1, yaw: FACE_EAST }), 0.7, paintedLane())
    expect(r.state.form).toBe('slime')
    expect(isSubmerged(r.state)).toBe(true)
    expect(speedOf(r.state)).toBeGreaterThan(PLAYER.runSpeed * 1.4)
  })

  it('выходит ровно 0,3 секунды и всё это время уязвима', () => {
    const env = paintedLane()
    const hidden = run(standAt(-19, 0, 9), input({ slime: true }), 0.2, env)
    const out = run(hidden.state, input(), 0.6, env)
    const exiting = out.path.filter((s) => s.form === 'exiting')
    expect(exiting.length * DT).toBeGreaterThan(SLIME.exitTime - 0.02)
    expect(exiting.length * DT).toBeLessThan(SLIME.exitTime + 0.03)
    expect(exiting.some(isSubmerged)).toBe(false)
    expect(out.state.form).toBe('human')
  })

  it('выбрасывается, если пол перекрасили', () => {
    const env = paintedLane()
    const hidden = run(standAt(-15, 0, 9), input({ slime: true }), 0.2, env)
    paintAt(env, hidden.state.pos, 1.5, BERRY)
    const out = run(hidden.state, input({ slime: true }), 0.1, env)
    expect(out.events).toContain('eject')
    expect(out.state.form).toBe('exiting')
    expect(out.state.pos.y).toBeGreaterThan(0.1)
  })

  it('заплыв на голый пол тоже выбрасывает', () => {
    const env = makeEnv()
    paintAt(env, vec(-19, 0, 9), 1.5, LIME)
    const r = run(standAt(-19, 0, 9), input({ slime: true, forward: 1, yaw: FACE_EAST }), 0.5, env)
    expect(r.events).toContain('eject')
  })

  it('заползает по своей стене на балкон', () => {
    const env = makeEnv()
    for (let z = -10; z < -6; z++) paintAt(env, vec(3.6, 0, z), 1.6, LIME)
    for (let y = 0; y <= 3; y += 0.5) paintAt(env, vec(3.6, y, -9.98), 1, LIME)
    for (let z = -13; z < -10; z++) paintAt(env, vec(3.6, 3, z), 1.4, LIME)
    const r = run(standAt(3.6, 0, -8), input({ slime: true, forward: 1, yaw: FACE_NORTH }), 1.15, env)
    expect(r.path.some((s) => s.climb >= 0)).toBe(true)
    expect(r.state.pos.y).toBeCloseTo(3)
    expect(r.state.form).toBe('slime')
  })

  it('не ползёт по голой стене', () => {
    const env = makeEnv()
    for (let z = -10; z < -6; z++) paintAt(env, vec(-3.8, 0, z), 0.9, LIME)
    const r = run(standAt(-3.8, 0, -8), input({ slime: true, forward: 1, yaw: FACE_NORTH }), 1, env)
    expect(Math.max(...r.path.map((s) => s.pos.y))).toBeLessThan(1)
  })

  it('висит на стене без движения и падает, когда стену перекрасили', () => {
    const env = makeEnv()
    paintAt(env, vec(-19, 0, 14), 1.8, LIME)
    for (let y = 0; y <= 3; y += 0.5) paintAt(env, vec(-19, y, 14.98), 1, LIME)
    const south = Math.PI
    const up = run(standAt(-19, 0, 14), input({ slime: true, forward: 1, yaw: south }), 0.35, env)
    expect(up.state.climb).toBeGreaterThanOrEqual(0)
    const hang = run(up.state, input({ slime: true, yaw: south }), 0.5, env)
    expect(hang.state.pos.y).toBeCloseTo(up.state.pos.y, 1)
    expect(isSubmerged(hang.state)).toBe(true)
    paintAt(env, { ...hang.state.pos, z: 14.98 }, 1.2, BERRY)
    const drop = run(hang.state, input({ slime: true, yaw: south }), 0.1, env)
    expect(drop.events).toContain('eject')
  })

  it('на верхнем краю краски борта останавливается, а не вылетает', () => {
    const env = makeEnv()
    paintAt(env, vec(-19, 0, 14), 1.8, LIME)
    for (let y = 0; y <= 4; y += 0.4) paintAt(env, vec(-19, y, 14.98), 1.2, LIME)
    const r = run(standAt(-19, 0, 14), input({ slime: true, forward: 1, yaw: Math.PI }), 2, env)
    expect(r.state.climb).toBeGreaterThanOrEqual(0)
    expect(r.state.pos.y).toBeLessThan(4)
    expect(r.state.pos.y).toBeGreaterThan(2.5)
  })

  it('в полёте слизь видна и через 0,8 секунды выходит', () => {
    const env = paintedLane()
    const hidden = run(standAt(-19, 0, 9), input({ slime: true }), 0.1, env)
    const air = run(hidden.state, (t) => input({ slime: true, jump: t < 0.02 }), 0.3, env)
    expect(air.state.form).toBe('slime')
    expect(isSubmerged(air.state)).toBe(false)
  })
})

describe('карта не ловит игрока', () => {
  it('случайные прогулки не заводят внутрь стен', () => {
    const env = makeEnv()
    for (let k = 0; k < 12; k++) {
      const r = run(
        standAt(-19, 0, k - 6),
        (t) => input({ forward: 1, yaw: Math.sin(t * (1 + k * 0.3)) * 3 + k, jump: Math.floor(t * 3 + k) % 4 === 0 }),
        6,
        env,
      )
      const stuck = r.path.flatMap((s) =>
        env.map.solids.filter((b) => {
          if (b.type !== 'box') return false
          const inside = s.pos.x > b.min.x - 0.34 && s.pos.x < b.max.x + 0.34 && s.pos.z > b.min.z - 0.34 && s.pos.z < b.max.z + 0.34
          return inside && s.pos.y + 1.6 > b.min.y && s.pos.y < b.max.y - 0.05
        }),
      )
      expect(stuck.map((b) => b.id)).toEqual([])
      expect(distanceXZ(r.state.pos, vec(0, 0, 0))).toBeLessThan(28)
    }
  })
})
