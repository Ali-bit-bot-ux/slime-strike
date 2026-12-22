/** Неизменяемый трёхмерный вектор. Все функции возвращают новый объект. */
export interface Vec3 {
  readonly x: number
  readonly y: number
  readonly z: number
}

export const ZERO: Vec3 = { x: 0, y: 0, z: 0 }

export const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z })
export const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })
export const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
export const scale = (a: Vec3, k: number): Vec3 => ({ x: a.x * k, y: a.y * k, z: a.z * k })
export const addScaled = (a: Vec3, b: Vec3, k: number): Vec3 => ({
  x: a.x + b.x * k,
  y: a.y + b.y * k,
  z: a.z + b.z * k,
})
export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z
export const cross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
})
export const length = (a: Vec3): number => Math.sqrt(dot(a, a))
export const distance = (a: Vec3, b: Vec3): number => length(sub(a, b))
export const distanceXZ = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.z - b.z)

export const normalize = (a: Vec3): Vec3 => {
  const len = length(a)
  return len > 1e-9 ? scale(a, 1 / len) : ZERO
}

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
export const lerpVec = (a: Vec3, b: Vec3, t: number): Vec3 => ({
  x: lerp(a.x, b.x, t),
  y: lerp(a.y, b.y, t),
  z: lerp(a.z, b.z, t),
})

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v)

/** Приводит угол к диапазону (-PI, PI]. */
export const wrapAngle = (a: number): number => {
  const two = Math.PI * 2
  const r = (((a + Math.PI) % two) + two) % two
  return r - Math.PI
}

export const lerpAngle = (a: number, b: number, t: number): number => a + wrapAngle(b - a) * t

/** Двигает значение к цели не быстрее, чем на maxDelta. */
export const approach = (v: number, target: number, maxDelta: number): number =>
  v < target ? Math.min(v + maxDelta, target) : Math.max(v - maxDelta, target)

/** Направление взгляда: yaw=0 смотрит в -Z, положительный pitch — вверх. */
export const lookDir = (yaw: number, pitch: number): Vec3 => {
  const c = Math.cos(pitch)
  return { x: -Math.sin(yaw) * c, y: Math.sin(pitch), z: -Math.cos(yaw) * c }
}

export const yawTo = (from: Vec3, to: Vec3): number => Math.atan2(-(to.x - from.x), -(to.z - from.z))
export const pitchTo = (from: Vec3, to: Vec3): number =>
  Math.atan2(to.y - from.y, Math.hypot(to.x - from.x, to.z - from.z))
