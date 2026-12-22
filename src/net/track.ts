import { distance, lerp, lerpAngle, lerpVec } from '../core/vec'
import type { ActorSnap } from './protocol'

interface Entry {
  readonly t: number
  readonly snap: ActorSnap
}

export interface TrackPoint {
  readonly snap: ActorSnap
  readonly speed: number
}

const KEEP = 1.2
const MAX_ENTRIES = 64

/** Снимки одного чужого игрока. Между ними позиция сглаживается. */
export class ActorTrack {
  private entries: readonly Entry[] = []

  push(t: number, snap: ActorSnap): void {
    const last = this.entries[this.entries.length - 1]
    if (last && t <= last.t) return
    this.entries = [...this.entries.filter((e) => e.t > t - KEEP).slice(-MAX_ENTRIES), { t, snap }]
  }

  get latest(): ActorSnap | null {
    return this.entries[this.entries.length - 1]?.snap ?? null
  }

  at(t: number): TrackPoint | null {
    const list = this.entries
    const last = list[list.length - 1]
    if (!last) return null
    const i = list.findIndex((e) => e.t >= t)
    if (i === -1) return { snap: last.snap, speed: 0 }
    const b = list[i]!
    const a = list[i - 1]
    // Появление в другом месте не сглаживаем: иначе игрок «пролетит» через карту.
    if (!a || a.snap.epoch !== b.snap.epoch || a.snap.alive !== b.snap.alive) return { snap: b.snap, speed: 0 }
    const k = (t - a.t) / (b.t - a.t)
    return {
      speed: distance(a.snap.pos, b.snap.pos) / (b.t - a.t),
      snap: {
        ...b.snap,
        pos: lerpVec(a.snap.pos, b.snap.pos, k),
        yaw: lerpAngle(a.snap.yaw, b.snap.yaw, k),
        pitch: lerp(a.snap.pitch, b.snap.pitch, k),
      },
    }
  }
}
