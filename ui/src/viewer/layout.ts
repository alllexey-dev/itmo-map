import type { MapObject, Point } from '../model'
import { orient } from '../frame.ts'
import { inspectable, numbered, purpose } from './catalog.ts'
import type { Path } from './routes'
import { wallOutlines } from './walls.ts'

export type Camera = Point & { scale: number }
export type Size = { width: number; height: number }
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))
export const projects = (c: Camera, p: Point, center: Point) => ({
  x: center.x + (p.x - c.x) * c.scale,
  y: center.y + (p.y - c.y) * c.scale,
})
/** A camera and the middle of the window it was set for. */
export type Held = { value: Camera; at: Point }
/** The same picture on the screen when a panel has moved the middle of the window. */
export const hold = ({ value: c, at }: Held, center: Point): Camera => ({
  x: c.x + (center.x - at.x) / c.scale,
  y: c.y + (center.y - at.y) / c.scale,
  scale: c.scale,
})
export function bounds(points: Point[]) {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (const p of points.length ? points : [{ x: 0, y: 0 }]) {
    left = Math.min(left, p.x)
    top = Math.min(top, p.y)
    right = Math.max(right, p.x)
    bottom = Math.max(bottom, p.y)
  }
  return { x: (left + right) / 2, y: (top + bottom) / 2, w: right - left, h: bottom - top }
}
export function corners(o: MapObject) {
  if (o.polygon?.length) return o.polygon
  const w = (o.w || 1) / 2,
    h = (o.h || 1) / 2
  return [
    { x: -w, y: -h },
    { x: w, y: -h },
    { x: w, y: h },
    { x: -w, y: h },
  ].map((p) => {
    const offset = orient(p, o.angle || 0)
    return { x: o.x + offset.x, y: o.y + offset.y }
  })
}
export function floorGeometry(objects: MapObject[], bearing: number) {
  const areas: MapObject[] = [],
    furniture: MapObject[] = [],
    labels: MapObject[] = []
  const positions = new Map<string, Point>(),
    footprints = new Map<string, ReturnType<typeof bounds>>()
  const points: Point[] = []
  for (const o of objects) {
    if (o.kind === 'wall' && o.polygon?.length) {
      for (const p of o.polygon) points.push(orient(p, -bearing))
      continue
    }
    const pts = corners(o).map((p) => orient(p, -bearing))
    for (const p of pts) points.push(p)
    positions.set(o.id, orient(o, -bearing))
    footprints.set(o.id, bounds(pts))
    if (o.kind === 'room' || o.kind === 'corridor') areas.push(o)
    else if (['desk', 'seat', 'chair', 'door'].includes(o.kind)) furniture.push(o)
    if (inspectable(o) && !['desk', 'chair', 'wall', 'door', 'seat'].includes(o.kind)) labels.push(o)
  }
  const outlines = wallOutlines(objects)
  areas.sort((a, b) => Number(a.kind === 'room') - Number(b.kind === 'room'))
  furniture.sort((a, b) => Number(a.kind === 'seat') - Number(b.kind === 'seat'))
  return {
    areas,
    walls: outlines.map((r) => 'M' + r.map((p) => p.x + ',' + p.y).join('L') + 'Z').join(''),
    /** The same outlines in screen axes, for the sides of the walls. */
    rings: outlines.map((r) => r.map((p) => orient(p, -bearing))),
    labels,
    positions,
    footprints,
    furniture,
    extent: bounds(points),
  }
}
type Geometry = ReturnType<typeof floorGeometry>

/** A box of `w` by `h` metres about a room; a floor smaller than that is shown whole and no farther away. */
export function around(room: Rect, floor: Rect, w: number, h: number): Rect {
  const isWide = floor.w > w,
    isTall = floor.h > h
  return {
    x: isWide ? room.x : floor.x,
    y: isTall ? room.y : floor.y,
    w: isWide ? Math.max(room.w, w) : floor.w,
    h: isTall ? Math.max(room.h, h) : floor.h,
  }
}
export function cameraFor(
  box: ReturnType<typeof bounds>,
  view: Size,
  context: 'route' | 'overview' | 'room' | 'point'
): Camera {
  const margin = context === 'route' ? 38 : context === 'overview' ? (view.width < 520 ? 12 : 19) : 26
  const min = context === 'route' ? 21 : context === 'point' ? 26 : context === 'room' ? 14 : 8
  const width = Math.max(80, view.width - 2 * margin),
    height = Math.max(80, view.height - 2 * margin)
  return {
    x: box.x,
    y: box.y,
    scale: clamp(Math.min(width / Math.max(min, box.w), height / Math.max(min, box.h)), 0.05, 125),
  }
}

export type Rect = Point & { w: number; h: number }
export type PlanLabel = Point & {
  o: MapObject
  key: string
  main: string
  sub: string
  icon: boolean
  size: number
  emphasis: boolean
}
export function collision(r: Rect, t: Rect) {
  return Math.abs(r.x - t.x) * 2 < r.w + t.w + 7 && Math.abs(r.y - t.y) * 2 < r.h + t.h + 5
}

// Project on the two screen axes and the segment normal. Reserving only
// the bends lets a long section cross a caption between its endpoints.
function crosses(r: Rect, points: Point[]) {
  const w = r.w / 2 + 6,
    h = r.h / 2 + 6
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      z = points[i]
    if (
      Math.min(a.x, z.x) > r.x + w ||
      Math.max(a.x, z.x) < r.x - w ||
      Math.min(a.y, z.y) > r.y + h ||
      Math.max(a.y, z.y) < r.y - h
    )
      continue
    const dx = z.x - a.x,
      dy = z.y - a.y
    if (Math.abs((r.x - a.x) * dy - (r.y - a.y) * dx) <= w * Math.abs(dy) + h * Math.abs(dx)) return true
  }
  return false
}
const priority: Record<string, number> = {
  entrance: 100,
  food: 90,
  coworking: 88,
  student: 77,
  library: 77,
  cloakroom: 73,
  toilet: 66,
  lift: 65,
  stairs: 59,
  health: 52,
  atm: 40,
  cooler: 36,
  aid: 30,
}
export function labelsFor(
  g: Geometry,
  camera: Camera,
  size: Size,
  center: Point,
  selected?: string,
  highlighted?: Set<string>,
  route: Point[] = [],
  reserved: Rect[] = []
): PlanLabel[] {
  const taken: Rect[] = [...reserved]
  if (route.length) {
    taken.push({ ...route[0], w: 32, h: 32 })
    const end = route.at(-1)!
    taken.push({ x: end.x, y: end.y - 12, w: 52, h: 56 })
  }
  const blocked = (r: Rect) => taken.some((t) => collision(t, r)) || crosses(r, route)
  const out: PlanLabel[] = []
  const { width, height } = size,
    s = camera.scale
  if (s >= 15)
    for (const o of g.furniture) {
      if (o.kind !== 'seat') continue
      const p = projects(camera, g.positions.get(o.id)!, center)
      taken.push({ ...p, w: Math.min(35, (o.w || 0.6) * s), h: Math.min(35, (o.h || 0.6) * s) })
    }
  const sorted = g.labels
    .map((o) => {
      const k = purpose(o),
        box = g.footprints.get(o.id)!
      const emphasis = o.id === selected || !!highlighted?.has(o.id)
      return {
        o,
        k,
        box,
        emphasis,
        rank:
          (o.id === selected ? 2000 : emphasis ? 1000 : 0) +
          (priority[k] || 0) +
          Math.min(18, Math.sqrt(box.w * box.h)),
      }
    })
    .sort((a, b) => b.rank - a.rank)
  for (const { o, k, box, emphasis } of sorted) {
    const pos = projects(camera, g.positions.get(o.id)!, center)
    if (pos.x < 0 || pos.y < 0 || pos.x > width || pos.y > height) continue
    const hasNumber = numbered(o.name)
    const generic = ['room', 'office', 'corridor'].includes(k)
    const w = box.w * s,
      h = box.h * s
    const icon = !generic
    const font = emphasis ? 15 : clamp(11 + Math.floor(s / 9), 11, 15)
    let main = o.name,
      sub = o.props?.title || ''
    if (icon) {
      const important = ['food', 'entrance', 'coworking', 'student', 'library', 'cloakroom'].includes(k)
      if (
        !important &&
        !emphasis &&
        s <
          (k === 'stairs' || k === 'toilet'
            ? 1.25
            : k === 'meeting' || k === 'hall' || k === 'cooler'
              ? 3.5
              : 7)
      )
        continue
      if (emphasis || s >= 13 || important) {
        main = hasNumber ? sub || main : main
        if (!main && emphasis) main = 'Место'
        sub = hasNumber && main !== o.name && s > 10 ? o.name : ''
      } else {
        main = ''
        sub = ''
      }
      if (!emphasis && ((main.length > 19 && s < 18) || (k === 'toilet' && s < 32))) main = ''
    } else {
      if (!emphasis && (font * main.length * 0.61 > w - 2 || h < 15 || (!hasNumber && s < 6))) continue
      if (!sub || sub.length * 7 + 6 > w || h < 43) sub = ''
    }
    const captionWidth = Math.max(main.length * font * 0.61, sub.length * 7)
    const pad = emphasis ? 34 : s < 3 ? 22 : 26
    const rect = {
      ...pos,
      w: Math.max(captionWidth, icon ? pad : 0),
      h: (icon ? pad : 0) + (main ? font + 4 : 0) + (sub ? 16 : 0),
    }
    if (icon && main) rect.y += (rect.h - pad) / 2
    if (
      rect.x - rect.w / 2 < 1 ||
      rect.x + rect.w / 2 > width - 1 ||
      rect.y - rect.h / 2 < 1 ||
      rect.y + rect.h / 2 > height - 1 ||
      blocked(rect)
    ) {
      if (!icon) continue
      main = ''
      sub = ''
      rect.w = rect.h = pad
      rect.y = pos.y
      if (
        blocked(rect) ||
        pos.x < pad / 2 ||
        pos.x > width - pad / 2 ||
        pos.y < pad / 2 ||
        pos.y > height - pad / 2
      )
        continue
    }
    out.push({ ...pos, o, key: k, icon, main, sub, size: font, emphasis })
    taken.push(rect)
  }
  return out
}

export type Leg = {
  level: number
  enter?: string
  leave?: string
  next?: number
  nodes: Path['nodes']
  index: number
  distance: number
}
export function legs(path: Path) {
  const all: Leg[] = []
  path.nodes.forEach((n, i) => {
    const previous = all.at(-1)
    if (!previous || previous.level !== n.level) {
      const via = path.edges[i - 1]?.kind
      if (previous) {
        previous.leave = via
        previous.next = n.level
      }
      all.push({ level: n.level, enter: via, nodes: [n], index: all.length, distance: 0 })
    } else {
      previous.nodes.push(n)
      previous.distance += path.edges[i - 1].distance
    }
  })
  return all
}
export function steps(path: Path) {
  const all = legs(path)
  return all.filter((l, i) => i === 0 || i === all.length - 1 || l.distance > 0 || l.leave !== l.enter)
}

// A stair landing with no walking segment is not a new instruction.
export function exitFloor(path: Path, legIndex: number) {
  return steps(path).find((l) => l.index > legIndex)?.level
}
