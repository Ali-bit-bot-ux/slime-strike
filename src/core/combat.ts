import { PLAYER } from './config'
import type { Form } from './movement'
import type { Vec3 } from './vec'
import { addScaled, dot, sub } from './vec'

/** Положение тела, по которому проверяется попадание. */
export interface Pose {
  readonly pos: Vec3
  readonly form: Form
  readonly submerged: boolean
}

export interface BodyHit {
  readonly dist: number
  readonly head: boolean
  readonly point: Vec3
}

export const HITBOX = {
  headY: 1.38,
  headR: 0.31,
  bodyLow: 0.36,
  bodyHigh: 0.98,
  bodyR: 0.42,
  slimeY: 0.3,
  slimeR: 0.36,
} as const

const raySphere = (o: Vec3, d: Vec3, c: Vec3, r: number): number | null => {
  const oc = sub(o, c)
  const b = dot(oc, d)
  const q = dot(oc, oc) - r * r
  const disc = b * b - q
  if (disc < 0) return null
  const t = -b - Math.sqrt(disc)
  return t >= 0 ? t : q <= 0 ? 0 : null
}

/** Луч против вертикальной капсулы: боковая поверхность и две полусферы. */
const rayCapsule = (o: Vec3, d: Vec3, base: Vec3, low: number, high: number, r: number): number | null => {
  const ox = o.x - base.x
  const oz = o.z - base.z
  const a = d.x * d.x + d.z * d.z
  let best: number | null = null
  if (a > 1e-9) {
    const b = ox * d.x + oz * d.z
    const disc = b * b - a * (ox * ox + oz * oz - r * r)
    if (disc >= 0) {
      const t = (-b - Math.sqrt(disc)) / a
      const y = o.y + d.y * t - base.y
      if (t >= 0 && y >= low && y <= high) best = t
    }
  }
  for (const y of [low, high]) {
    const t = raySphere(o, d, { ...base, y: base.y + y }, r)
    if (t !== null && (best === null || t < best)) best = t
  }
  return best
}

/** Попадание в игрока. Слизь под краской неуязвима. */
export const rayPose = (o: Vec3, d: Vec3, pose: Pose, maxDist: number): BodyHit | null => {
  if (pose.submerged) return null
  if (pose.form === 'slime') {
    const t = raySphere(o, d, { ...pose.pos, y: pose.pos.y + HITBOX.slimeY }, HITBOX.slimeR)
    return t !== null && t <= maxDist ? { dist: t, head: false, point: addScaled(o, d, t) } : null
  }
  const head = raySphere(o, d, { ...pose.pos, y: pose.pos.y + HITBOX.headY }, HITBOX.headR)
  const body = rayCapsule(o, d, pose.pos, HITBOX.bodyLow, HITBOX.bodyHigh, HITBOX.bodyR)
  if (head === null && body === null) return null
  const isHead = head !== null && (body === null || head <= body)
  const t = isHead ? head! : body!
  return t <= maxDist ? { dist: t, head: isHead, point: addScaled(o, d, t) } : null
}

export const centerOf = (pos: Vec3, form: Form): Vec3 => ({
  ...pos,
  y: pos.y + (form === 'slime' ? HITBOX.slimeY : PLAYER.height * 0.5),
})
