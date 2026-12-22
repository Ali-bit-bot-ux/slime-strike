import type { Pose } from './combat'
import { lerpVec } from './vec'

interface Entry {
  readonly t: number
  readonly pose: Pose
}

const KEEP = 0.6

/** Недавние позиции игрока: выстрел проверяется по тому, что стрелок видел на экране. */
export class PoseHistory {
  private entries: readonly Entry[] = []

  push(t: number, pose: Pose): void {
    this.entries = [...this.entries.filter((e) => e.t > t - KEEP && e.t < t), { t, pose }]
  }

  reset(): void {
    this.entries = []
  }

  at(t: number): Pose | null {
    const list = this.entries
    const last = list[list.length - 1]
    if (!last) return null
    if (t >= last.t) return last.pose
    const first = list[0]!
    if (t <= first.t) return first.pose
    const i = list.findIndex((e) => e.t >= t)
    const a = list[i - 1]!
    const b = list[i]!
    const k = (t - a.t) / Math.max(1e-6, b.t - a.t)
    return { pos: lerpVec(a.pose.pos, b.pose.pos, k), form: b.pose.form, submerged: a.pose.submerged && b.pose.submerged }
  }
}
