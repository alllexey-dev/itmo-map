import type { MapObject, Point } from '../model'
import { orient } from '../frame.ts'

/**
 * One side of a wall. Walking along it, the wall itself is always on the same hand, so (-dy, dx) looks out of
 * it. The importer writes walls as closed outlines cut into such sides.
 */
export type Face = readonly [Point, Point]
type Line = { points: Point[]; thickness: number }

/** Thickness of a wall that is neither closed nor says its own. */
const THICKNESS = 0.1
/** How far apart the ends of one outline may be: thicker walls are not expected. */
const JOINT = 0.4
const CLOSING = 0.6
/** A wall with a thickness (`h`) is a centre line, as the editor draws them; without one it is a side. */
const isLine = (o: MapObject) => (o.h ?? 0) > 0
const isWall = (o: MapObject) => o.kind === 'wall' && (o.polygon?.length ?? 0) > 1
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const length = ([a, b]: Face) => distance(a, b)
const same = (a: Point, b: Point) => distance(a, b) < 0.002
const key = (p: Point) => p.x.toFixed(2) + ',' + p.y.toFixed(2)
const segments = (points: Point[]) => points.slice(1).map((b, i): Face => [points[i], b])

/** Both sides of a drawn line, with mitred corners. */
function sidesOf({ points: line, thickness }: Line): Face[] {
  const points = line.filter((p, i) => !i || !same(p, line[i - 1]))
  if (points.length < 2) return []
  const closed = points.length > 3 && same(points[0], points.at(-1)!)
  if (closed) points.pop()
  const n = points.length
  const normal = (i: number) => {
    const a = points[i],
      b = points[(i + 1) % n],
      l = distance(a, b)
    return { x: -(b.y - a.y) / l, y: (b.x - a.x) / l }
  }
  const side = (sign: number) =>
    points.map((p, i) => {
      const after = closed || i < n - 1 ? normal(i) : normal(i - 1)
      const before = closed || i > 0 ? normal((i - 1 + n) % n) : after
      const x = before.x + after.x,
        y = before.y + after.y
      // Sharp corners: the mitre is no longer than two thicknesses.
      const k = (sign * thickness) / Math.max(0.5, (x * x + y * y) / 2)
      return { x: p.x + (x * k) / 2, y: p.y + (y * k) / 2 }
    })
  const left = side(1),
    right = side(-1).reverse()
  const ring = (all: Point[]) => segments([...all, all[0]])
  return closed ? [...ring(left), ...ring(right)] : ring([...left, ...right])
}

/** Walls drawn one by one become one line where exactly two of them meet; a junction is covered by all. */
function joined(walls: MapObject[]): Line[] {
  const lines: Line[] = walls.map((o) => ({ points: [...o.polygon!], thickness: o.h! }))
  const ends = new Map<string, Set<Line>>()
  const at = (p: Point) => ends.get(key(p))!
  for (const l of lines)
    for (const p of [l.points[0], l.points.at(-1)!]) ends.set(key(p), (ends.get(key(p)) ?? new Set()).add(l))
  for (const [k, two] of ends) {
    const [a, b] = two
    if (two.size !== 2 || a.thickness !== b.thickness) continue
    if (key(a.points.at(-1)!) !== k) a.points.reverse()
    if (key(b.points[0]) !== k) b.points.reverse()
    if (key(a.points.at(-1)!) !== k || key(b.points[0]) !== k) continue
    a.points.push(...b.points.slice(1))
    const far = at(b.points.at(-1)!)
    far.delete(b)
    far.add(a)
    two.clear()
    lines.splice(lines.indexOf(b), 1)
  }
  for (const l of lines)
    for (const [end, next] of [
      [0, 1],
      [l.points.length - 1, l.points.length - 2],
    ]) {
      const p = l.points[end],
        q = l.points[next],
        d = distance(p, q)
      if (at(p).size < 2 || !d || same(l.points[0], l.points.at(-1)!)) continue
      const k = l.thickness / 2 / d
      l.points[end] = { x: p.x + (p.x - q.x) * k, y: p.y + (p.y - q.y) * k }
    }
  return lines
}

/** What is left of a side when a stretch of wall `width` long around `at` is taken away. */
function without(face: Face, at: Point, angle: number, width: number, reach = 0.16): Face[] {
  const [a, b] = face.map((p) => orient({ x: p.x - at.x, y: p.y - at.y }, -angle))
  const lo = Math.min(a.x, b.x),
    hi = Math.max(a.x, b.x)
  const half = width / 2
  if (Math.abs(a.y) > reach || Math.abs(b.y) > reach) return [face]
  if (hi <= -half + 0.002 || lo >= half - 0.002) return [face]
  if (hi - lo < 0.02) return []
  const point = (x: number): Point => {
    const t = (x - a.x) / (b.x - a.x)
    return {
      x: face[0].x + (face[1].x - face[0].x) * t,
      y: face[0].y + (face[1].y - face[0].y) * t,
    }
  }
  const first = a.x < b.x ? -half : half
  const out: Face[] = [
    [face[0], point(first)],
    [point(-first), face[1]],
  ]
  const forward = Math.sign(b.x - a.x)
  return [
    ...((first - a.x) * forward > 0.002 ? [out[0]] : []),
    ...((b.x + first) * forward > 0.002 ? [out[1]] : []),
  ]
}

type Ring = { points: Point[]; gap: number }
/**
 * Joins sides into outlines. Two loose ends across a removed stretch get a flat end; `gap` is how far apart the
 * last two were.
 */
function outlines(faces: Face[]): Ring[] {
  const starts = new Map<string, number[]>()
  faces.forEach((f, i) => {
    const k = key(f[0])
    const list = starts.get(k)
    if (list) list.push(i)
    else starts.set(k, [i])
  })
  const used = new Uint8Array(faces.length)
  const ended = new Set(faces.map((f) => key(f[1])))
  // A chain with a loose start goes from it, not from its middle.
  const loose = faces.flatMap((f, i) => (ended.has(key(f[0])) ? [] : [i]))
  const chains: Point[][] = []
  for (const first of [...loose, ...faces.keys()]) {
    if (used[first]) continue
    const chain = [faces[first][0]]
    for (let i: number | undefined = first; i !== undefined;) {
      used[i] = 1
      chain.push(faces[i][1])
      i = starts.get(key(faces[i][1]))?.find((j) => !used[j])
    }
    chains.push(chain)
  }
  const isClosed = (c: Point[]) => key(c[0]) === key(c.at(-1)!)
  const rings: Ring[] = chains.filter(isClosed).map((points) => ({ points, gap: 0 }))
  const open = chains.filter((c) => !isClosed(c))
  while (open.length) {
    const ring = open.pop()!
    for (;;) {
      const gap = (c: Point[]) => distance(c[0], ring.at(-1)!)
      const next = open.reduce<Point[] | undefined>(
        (best, c) => (gap(c) < (best ? gap(best) : JOINT) ? c : best),
        undefined
      )
      if (!next || gap(next) >= gap(ring)) break
      open.splice(open.indexOf(next), 1)
      ring.push(...next)
    }
    rings.push({ points: [...ring, ring[0]], gap: distance(ring[0], ring.at(-1)!) })
  }
  return rings
}

/** Outlines of the walls of a floor, with openings where the doors are. */
export function wallOutlines(objects: MapObject[]): Point[][] {
  const walls = objects.filter(isWall)
  const solid: Face[] = [],
    lines = joined(walls.filter(isLine))
  for (const { points, gap } of outlines(
    walls.filter((o) => !isLine(o)).flatMap((o) => segments(o.polygon!))
  )) {
    // A side without the rest of its outline is all there is of that wall, a very short one is its lost end.
    if (points.length > 3 && gap < CLOSING) solid.push(...segments(points))
    else if (gap > JOINT) lines.push({ points: points.slice(0, -1), thickness: THICKNESS })
  }
  const doors = objects.filter((o) => o.kind === 'door')
  const cut = (faces: Face[], reach?: number) => {
    for (const d of doors) faces = faces.flatMap((f) => without(f, d, d.angle ?? 0, d.w ?? 0.9, reach))
    return faces
  }
  return outlines([
    ...cut(solid),
    ...lines.flatMap((l) => cut(sidesOf(l), Math.max(0.16, l.thickness * 0.6))),
  ]).map((r) => r.points)
}

/** Sides of one wall run in opposite directions; its flat ends and corners do not. */
const facing = (f: Face, g: Face) =>
  (f[1].x - f[0].x) * (g[1].x - g[0].x) + (f[1].y - f[0].y) * (g[1].y - g[0].y) < -0.9 * length(f) * length(g)
/** Whether `other` lies wholly on the other side of the wall `wall` belongs to. */
export function isOtherSide(wall: MapObject, other: MapObject) {
  if (wall.level !== other.level || wall.polygon?.length !== 2 || other.polygon?.length !== 2) return false
  const [a, b] = wall.polygon,
    f = other.polygon as unknown as Face
  const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI
  const at = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  return facing(f, [a, b]) && !without(f, at, angle, Math.hypot(b.x - a.x, b.y - a.y)).length
}

/**
 * Edits that take a wall away. An imported wall has two sides: the other one goes too, and what
 * reaches further than the wall stays.
 */
export function removeWall(
  objects: MapObject[],
  wall: MapObject,
  newId: () => string
): (MapObject | string)[] {
  if (isLine(wall) || wall.polygon?.length !== 2) return [wall.id]
  const face = wall.polygon as unknown as Face
  const [a, b] = face
  const at = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI
  const out: (MapObject | string)[] = [wall.id]
  for (const o of objects) {
    if (o.kind !== 'wall' || o.level !== wall.level || o.id === wall.id) continue
    if (isLine(o) || o.polygon?.length !== 2) continue
    const old = o.polygon as unknown as Face
    if (!facing(old, face)) continue
    const left = without(old, at, angle, length(face))
    if (left.length === 1 && left[0] === old) continue
    if (!left.length) out.push(o.id)
    left.forEach((f, i) =>
      out.push({
        ...o,
        id: i ? newId() : o.id,
        x: (f[0].x + f[1].x) / 2,
        y: (f[0].y + f[1].y) / 2,
        polygon: [...f],
      })
    )
  }
  return out
}

export const SHADES = 5
// Light falls from the top left of the screen.
const LIGHT = { x: -0.55, y: -0.84 }
/** Pixels per metre between which the walls rise, as at zoom 19 of the old map. */
const RISE = [11, 22] as const
const HEIGHT = 1.2

/** How much wider the tops of the walls are than their feet for a camera right above the plan. */
export function lift(scale: number, height: number) {
  const t = Math.max(0, Math.min(1, (scale - RISE[0]) / (RISE[1] - RISE[0])))
  const wall = HEIGHT * t * t * (3 - 2 * t)
  // MapLibre's camera stands one and a half screens above the ground.
  const camera = (1.5 * height) / scale
  return Math.min(0.095, wall / (camera - wall))
}

/**
 * Sides of the walls that look at the camera, the far ones first: a near wall covers what is behind
 * it. Neighbours of one shade share a path. `rings` are in screen axes and metres, the result is in
 * pixels from the point under the camera.
 */
export function wallSides(
  rings: Point[][],
  camera: Point & { scale: number },
  lifted: number,
  half: { left: number; right: number; top: number; bottom: number }
): { shade: number; d: string }[] {
  const sides: { shade: number; d: string; far: number }[] = []
  const s = camera.scale,
    k = 1 + lifted
  for (const ring of rings)
    for (let i = 1; i < ring.length; i++) {
      const ax = (ring[i - 1].x - camera.x) * s,
        ay = (ring[i - 1].y - camera.y) * s,
        bx = (ring[i].x - camera.x) * s,
        by = (ring[i].y - camera.y) * s
      if (
        Math.max(ax, bx) < -half.left ||
        Math.min(ax, bx) > half.right ||
        Math.max(ay, by) < -half.top ||
        Math.min(ay, by) > half.bottom
      )
        continue
      const nx = ay - by,
        ny = bx - ax
      if (nx * ax + ny * ay >= 0) continue
      const light = (nx * LIGHT.x + ny * LIGHT.y) / (Math.hypot(nx, ny) || 1)
      const dx = bx - ax,
        dy = by - ay
      const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)))
      const f = (n: number) => n.toFixed(1)
      sides.push({
        shade: Math.round(((light + 1) / 2) * (SHADES - 1)),
        d: `M${f(ax)} ${f(ay)}L${f(bx)} ${f(by)}L${f(bx * k)} ${f(by * k)}L${f(ax * k)} ${f(ay * k)}Z`,
        far: Math.hypot(ax + dx * t, ay + dy * t),
      })
    }
  sides.sort((a, b) => b.far - a.far)
  const paths: { shade: number; d: string }[] = []
  for (const { shade, d } of sides) {
    const last = paths.at(-1)
    if (last?.shade === shade) last.d += d
    else paths.push({ shade, d })
  }
  return paths
}
