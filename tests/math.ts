import type { Vec3 } from '../src/core/vec'
import { dot } from '../src/core/vec'

export const angleBetween = (a: Vec3, b: Vec3): number => Math.acos(Math.min(1, dot(a, b)))
