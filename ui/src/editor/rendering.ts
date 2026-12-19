import type { MapObject as Item, Point } from '../model'
import { bounds, outline } from './geometry.ts'

// Immutable edits replace only the changed shapes. Weak keys keep cached geometry out of undo snapshots.
const boxes = new WeakMap<Item, ReturnType<typeof bounds>>()
const commands = new WeakMap<Item, string>()

export function inView(center: Point, width: number, height: number) {
  const x = center.x,
    y = center.y
  return (o: Item) => {
    let box = boxes.get(o)
    if (!box) {
      box = bounds(outline(o))
      boxes.set(o, box)
    }
    return Math.abs(x - box.x) * 2 <= width + box.w && Math.abs(y - box.y) * 2 <= height + box.h
  }
}

// A large imported floor can have tens of thousands of segments. Use a single SVG path
// and find the individual wall only when a pointer lands on its transparent hit area.
export function wallPath(walls: Item[]) {
  return walls
    .map((o) => {
      let path = commands.get(o)
      if (!path) {
        path =
          'M' +
          outline(o)
            .map((p) => p.x + ',' + p.y)
            .join('L')
        commands.set(o, path)
      }
      return path
    })
    .join('')
}

export function pickWall(walls: Item[], p: Point) {
  let nearest: Item | undefined,
    best = Infinity
  for (const o of walls) {
    const line = outline(o)
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1],
        b = line[i]
      const dx = b.x - a.x,
        dy = b.y - a.y
      const u = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)
      const t = Math.max(0, Math.min(1, u))
      const d = (p.x - a.x - dx * t) ** 2 + (p.y - a.y - dy * t) ** 2
      if (d < best) {
        best = d
        nearest = o
      }
    }
  }
  return nearest
}
