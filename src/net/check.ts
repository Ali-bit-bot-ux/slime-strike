import type { Vec3 } from '../core/vec'

/** Проверки данных из сети. Всё, что не прошло, превращается в null и отбрасывается. */
export type Raw = Readonly<Record<string, unknown>>

export const asObject = (v: unknown): Raw | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Raw) : null

export const num = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null

export const int = (v: unknown, lo: number, hi: number): number | null => {
  const n = num(v, lo, hi)
  return n !== null && Number.isInteger(n) ? n : null
}

export const list = (v: unknown, max: number): readonly unknown[] | null => (Array.isArray(v) && v.length <= max ? v : null)

/** Разбирает каждый элемент. Один испорченный портит весь список. */
export const listOf = <T>(v: unknown, max: number, one: (x: unknown) => T | null): readonly T[] | null => {
  const raw = list(v, max)
  if (!raw) return null
  const out: T[] = []
  for (const x of raw) {
    const r = one(x)
    if (r === null) return null
    out.push(r)
  }
  return out
}

export const vec3 = (v: unknown, limit: number): Vec3 | null => {
  const raw = list(v, 3)
  if (!raw || raw.length !== 3) return null
  const [x, y, z] = raw.map((n) => num(n, -limit, limit))
  return x === null || y === null || z === null || x === undefined || y === undefined || z === undefined ? null : { x, y, z }
}

const round = (v: number, k: number): number => Math.round(v * k) / k
export const pack3 = (v: Vec3, k = 1000): readonly [number, number, number] => [round(v.x, k), round(v.y, k), round(v.z, k)]
export const pack1 = (v: number, k = 1000): number => round(v, k)

/** Строгий разбор JSON с ограничением размера. */
export const parseJson = (data: unknown, maxLength: number): Raw | null => {
  if (typeof data !== 'string' || data.length > maxLength) return null
  try {
    return asObject(JSON.parse(data))
  } catch {
    return null
  }
}
