import type { Point } from './model'

// Camera coordinates only. Editing and share links stay in the metric building frame.
export function orient({ x, y }: Point, degrees: number): Point {
  const a = (degrees * Math.PI) / 180
  return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) }
}
