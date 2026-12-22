import { orient } from '../frame.ts'
import type { Building, Edge, MapObject, Point } from '../model'
import { corners } from '../viewer/layout.ts'
import { removeWall } from '../viewer/walls.ts'
import {
  attach,
  bounds,
  descendants,
  nearestWall,
  roomAt as roomIdAt,
  structural,
  uid,
  update,
} from './geometry.ts'
import { place as placeKind, presets } from './library.ts'

/** An object to add or to replace; a string is the id of one to remove. */
export type Edit = MapObject | string
export const edgeKey = (e: Pick<Edge, 'from' | 'to'>) => [e.from, e.to].sort().join('>')
export const isItem = (o: MapObject) => !structural(o)
export const isClosed = (e: Edge, now = Date.now()) => !!e.until && !(Date.parse(e.until) <= now)

/** Seats and chairs stand at their desk: it carries them and speaks for them. */
export const deskOf = (o: MapObject) =>
  (o.kind === 'seat' || o.kind === 'chair') && o.anchor?.kind === 'parent' ? o.anchor.id : undefined
export const kidsOf = (objects: MapObject[], desk: string) => objects.filter((o) => deskOf(o) === desk)
/** What goes with an object when it moves or disappears: the walls of a room are part of it. */
export const wallsOf = (objects: MapObject[], room: string) =>
  objects.filter((o) => o.kind === 'wall' && o.room === room)

/** A new number has to be checked against My ITMO again before a seat can be booked. */
export const rename = (o: MapObject, name: string): MapObject => ({
  ...o,
  name,
  booking: o.booking && name !== o.name ? { ...o.booking, confirmed: false } : o.booking,
})

/** Applies one step of the editor. Everything that stands on a changed object follows it. */
export function applyEdits(b: Building, edits: Edit[]): Building {
  const known = new Set(b.objects.map((o) => o.id))
  const gone = new Set(edits.filter((e) => typeof e === 'string'))
  const items = edits.filter((e) => typeof e !== 'string')
  const changed = items.filter((o) => known.has(o.id))
  const added = items.filter((o) => !known.has(o.id))
  let objects = changed.length ? update(b.objects, changed) : b.objects
  if (added.length) objects = objects.concat(added)
  if (!gone.size) return { ...b, objects }

  // What cannot stand without the removed object goes too, the rest stays where it is.
  for (const o of objects) {
    const support = o.anchor?.id
    if (support && gone.has(support) && (o.kind === 'door' || deskOf(o))) gone.add(o.id)
  }
  objects = objects.flatMap((o) => {
    if (gone.has(o.id)) return []
    let next = o
    if (o.anchor && gone.has(o.anchor.id)) next = { ...next, anchor: undefined }
    if (o.room && gone.has(o.room)) next = { ...next, room: undefined }
    const connects = o.props?.connects?.split(',').map((id) => id.trim())
    if (connects?.some((id) => gone.has(id)))
      next = { ...next, props: { ...next.props, connects: connects.filter((id) => !gone.has(id)).join() } }
    return [next]
  })
  const nodes = b.nodes.some((n) => n.object && gone.has(n.object))
    ? b.nodes.map((n) => (n.object && gone.has(n.object) ? { ...n, object: undefined } : n))
    : b.nodes
  return { ...b, objects, nodes }
}

/** Removes objects with what belongs to them. A door on what is left of a cut wall keeps its place. */
export function removeAll(b: Building, chosen: MapObject[]): Building {
  const edits = chosen.flatMap((o): Edit[] =>
    o.kind === 'wall'
      ? removeWall(b.objects, o, uid)
      : [o.id, ...(o.kind === 'room' ? wallsOf(b.objects, o.id).map((w) => w.id) : [])]
  )
  const cut = new Set(edits.filter((e) => typeof e !== 'string').map((o) => o.id))
  const lost = b.objects.filter((o) => o.kind === 'door' && o.anchor && cut.has(o.anchor.id))
  const next = applyEdits(b, edits)
  if (!lost.length) return next
  const doors = new Map(lost.map((d) => [d.id, nearestWall(next.objects, d)]))
  return {
    ...next,
    objects: next.objects.flatMap((o) => (doors.has(o.id) ? (doors.get(o.id) ?? []) : o)),
  }
}

/** Objects of `after` that are not those of `before`, for lists of one order. */
export const changedOf = (before: MapObject[], after: MapObject[]) => after.filter((o, i) => o !== before[i])

export function toLocal(o: MapObject, p: Point): Point {
  return orient({ x: p.x - o.x, y: p.y - o.y }, -(o.angle ?? 0))
}
export function toWorld(o: Point & { angle?: number }, p: Point): Point {
  const d = orient(p, o.angle ?? 0)
  return { x: o.x + d.x, y: o.y + d.y }
}
/** Turns new objects together around a point. */
export const turned = (items: MapObject[], angle: number, at: Point) =>
  items.map((o) => {
    const spin = (p: Point) => toWorld({ ...at, angle }, { x: p.x - at.x, y: p.y - at.y })
    return { ...o, ...spin(o), angle: ((o.angle ?? 0) + angle + 360) % 360, polygon: o.polygon?.map(spin) }
  })
export const shifted = (items: MapObject[], d: Point) =>
  items.map((o) => {
    const move = (p: Point) => ({ x: p.x + d.x, y: p.y + d.y })
    return { ...o, ...move(o), polygon: o.polygon?.map(move) }
  })

export const sideOf = (o: MapObject): 'left' | 'right' => (o.props?.side === 'right' ? 'right' : 'left')
/** Seats of a desk in the order they stand along it. */
export function seatsOn(desk: MapObject, kids: MapObject[], side: 'left' | 'right') {
  return kids
    .filter((k) => k.kind === 'seat' && sideOf(k) === side)
    .sort((a, b) => toLocal(desk, a).y - toLocal(desk, b).y)
}

/**
 * Lays the seats out again after the size of the desk or their number changed. Seats keep their identity,
 * number and booking; new ones have no number until someone gives it.
 */
export function seat(
  desk: MapObject,
  old: MapObject,
  kids: MapObject[],
  left: number,
  right: number
): Edit[] {
  const w = desk.w!,
    h = desk.h!
  const edits: Edit[] = []
  const both = left > 0 && right > 0
  for (const [side, count] of [
    ['left', left],
    ['right', right],
  ] as const) {
    const had = seatsOn(old, kids, side)
    edits.push(...had.slice(count).map((s) => s.id))
    const sw = both ? w * 0.47 : Math.min(w * 0.93, 0.85)
    const sign = side === 'left' ? -1 : 1
    for (let i = 0; i < count; i++) {
      const known = had[i]
      edits.push(
        attach(
          {
            ...(known ?? { id: uid(), name: '', kind: 'seat' }),
            ...toWorld(desk, { x: sign * (w / 2 - sw / 2 - w * 0.02), y: ((i + 0.5) / count - 0.5) * h }),
            level: desk.level,
            room: desk.room,
            w: sw,
            h: (h / count) * 0.93,
            angle: desk.angle,
            props: { ...known?.props, side },
          },
          desk,
          'parent'
        )
      )
    }
  }
  for (const k of kids) {
    if (k.kind === 'seat') continue
    const p = toLocal(old, k)
    const at = { x: (Math.sign(p.x) || 1) * (w / 2 + Math.abs(p.x) - old.w! / 2), y: (p.y * h) / old.h! }
    edits.push(attach({ ...k, ...toWorld(desk, at) }, desk, 'parent'))
  }
  return edits
}

/** Something the library can put on the plan. */
export interface Stamp {
  id: string
  name: string
  kind: string
  w: number
  h: number
  left?: number
  right?: number
  /** Stands with its back to a wall. */
  isWallside?: boolean
}
export const FURNITURE: Stamp[] = [
  { id: 'four', name: 'Стол на 4', kind: 'desk', w: 1.5, h: 1.9, left: 2, right: 2 },
  { id: 'pair', name: 'Парта', kind: 'desk', w: 0.65, h: 1.3, left: 2 },
  { id: 'single', name: 'Стол', kind: 'desk', w: 0.75, h: 1.2, left: 1 },
  { id: 'counter', name: 'Стойка у стены', kind: 'desk', w: 0.6, h: 4, left: 4, isWallside: true },
  { id: 'sofa', name: 'Диван', kind: 'chair', w: 0.85, h: 1.9, isWallside: true },
  { id: 'chair', name: 'Стул', kind: 'chair', w: 0.45, h: 0.45 },
  { id: 'seat', name: 'Место', kind: 'seat', w: 0.6, h: 0.6 },
]
const stamp = (kind: string, name: string): Stamp => {
  const [, w, h] = presets[kind] ?? ['', 0.6, 0.6]
  return { id: 'kind:' + kind, name, kind, w, h }
}
/** Equipment: what every plan knows, then the types of this one. */
export const equipment = (b: Building) => [
  ...['socket', 'cooler', 'aid'].map((k) => stamp(k, b.types[k]?.name ?? presets[k][0])),
  ...Object.entries(b.types)
    .filter(([k]) => !Object.hasOwn(presets, k))
    .map(([k, t]) => stamp(k, t.name)),
]
export const PASSAGES = ['stairs', 'lift', 'entrance'].map((k) => stamp(k, presets[k][0]))
/** Saved arrangements of the building. */
export const templates = (b: Building) =>
  Object.entries(b.templates ?? {}).map(([kind, t]): Stamp => {
    const box = bounds(t.objects.flatMap(corners))
    return { id: 'kind:' + kind, name: t.name, kind, w: box.w, h: box.h }
  })

/** New objects of a stamp at a point, the main one first. */
export function build(b: Building, t: Stamp, at: Point & { angle: number; level: number }): MapObject[] {
  if (t.kind !== 'desk' && t.kind !== 'chair') return turned(placeKind(b, t.kind, at.level, at), at.angle, at)
  const body: MapObject = {
    id: uid(),
    kind: t.kind,
    name: '',
    level: at.level,
    x: at.x,
    y: at.y,
    w: t.w,
    h: t.h,
    angle: at.angle,
  }
  const seats = seat(body, body, [], t.left ?? 0, t.right ?? 0) as MapObject[]
  return t.kind === 'desk' ? [body, ...seats] : [body]
}
/** The room every new object stands in. */
export const settle = (objects: MapObject[], items: MapObject[]) =>
  items.map((o) => (isItem(o) && o.kind !== 'door' ? { ...o, room: roomIdAt(objects, o.level, o) } : o))

/** Walls of a new room: one for each side, because a door stands on a straight wall. */
export function roomOf(points: Point[], level: number, thickness = 0.15): MapObject[] {
  const box = bounds(points)
  const room: MapObject = {
    id: uid(),
    kind: 'room',
    name: '',
    level,
    x: box.x,
    y: box.y,
    polygon: points,
    props: { subclass: 'unspecified' },
  }
  return [room, ...wallsAlong([...points, points[0]], level, thickness).map((w) => ({ ...w, room: room.id }))]
}
export const wallsAlong = (points: Point[], level: number, thickness = 0.15) =>
  points.slice(1).map((b, i): MapObject => {
    const a = points[i]
    return {
      id: uid(),
      kind: 'wall',
      name: '',
      level,
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      w: Math.hypot(a.x - b.x, a.y - b.y),
      h: thickness,
      polygon: [a, b],
    }
  })

// --- Geometry of rooms

export function inside(polygon: Point[], p: Point) {
  let yes = false
  let a = polygon.at(-1)!
  for (const b of polygon) {
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) yes = !yes
    a = b
  }
  return yes
}
export function area(polygon: Point[]) {
  let sum = 0
  let a = polygon.at(-1)!
  for (const b of polygon) {
    sum += a.x * b.y - b.x * a.y
    a = b
  }
  return Math.abs(sum) / 2
}
/** The smallest room around a point, a corridor when there is none. */
export function roomAt(rooms: MapObject[], p: Point): MapObject | undefined {
  let best: MapObject | undefined
  let size = Infinity
  for (const r of rooms) {
    if (!r.polygon || !inside(r.polygon, p)) continue
    const s = area(r.polygon) + (r.kind === 'corridor' ? 1e6 : 0)
    if (s < size) {
      size = s
      best = r
    }
  }
  return best
}
export const edgesOf = (polygon: Point[]) =>
  polygon.map((a, i) => [a, polygon[(i + 1) % polygon.length]] as const)
export const direction = (a: Point, b: Point) => (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI
/** The angle of the longest wall, unless the room has an axis of its own: furniture is square to it. */
export function roomAngle(room?: MapObject) {
  if (!room?.polygon) return 0
  if (room.angle) return room.angle
  const [a, b] = edgesOf(room.polygon).reduce((x, y) =>
    Math.hypot(y[1].x - y[0].x, y[1].y - y[0].y) > Math.hypot(x[1].x - x[0].x, x[1].y - x[0].y) ? y : x
  )
  return direction(a, b)
}
export function onSegment(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x,
    dy = b.y - a.y
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)))
  const q = { x: a.x + dx * t, y: a.y + dy * t }
  return { ...q, distance: Math.hypot(p.x - q.x, p.y - q.y) }
}
const square = (a: number, b: number) => {
  const d = (((a - b) % 90) + 90) % 90
  return Math.min(d, 90 - d) < 2
}

export type Guide = [Point, Point]
/** Pulls a moved object to the walls of its room and into line with the desks around it. */
export function snap(
  o: MapObject,
  room: MapObject | undefined,
  others: MapObject[],
  reach: number
): { x: number; y: number; guides: Guide[] } {
  let at = { x: o.x, y: o.y }
  const guides: Guide[] = []
  const angle = o.angle ?? 0
  const free = { x: true, y: true }
  const { w = 0.6, h = 0.6 } = o
  if (room?.polygon) {
    const near = edgesOf(room.polygon)
      .filter(([a, b]) => square(direction(a, b), angle))
      .map(([a, b]) => ({ a, b, hit: onSegment(at, a, b) }))
      .sort((p, q) => p.hit.distance - q.hit.distance)
    for (const { a, b } of near) {
      const hit = onSegment(at, a, b)
      const n = orient({ x: hit.x - at.x, y: hit.y - at.y }, -angle)
      const axis = Math.abs(n.x) > Math.abs(n.y) ? 'x' : 'y'
      if (!free[axis] || Math.abs(axis === 'x' ? n.y : n.x) > 0.1) continue
      const shift = Math.abs(n[axis]) - (axis === 'x' ? w : h) / 2
      if (Math.abs(shift) > reach) continue
      const move = orient(
        axis === 'x' ? { x: Math.sign(n.x) * shift, y: 0 } : { x: 0, y: Math.sign(n.y) * shift },
        angle
      )
      at = { x: at.x + move.x, y: at.y + move.y }
      free[axis] = false
      guides.push([a, b])
    }
  }
  for (const axis of ['x', 'y'] as const) {
    if (!free[axis]) continue
    let best: { shift: number; other: MapObject } | undefined
    for (const other of others) {
      if (!square(other.angle ?? 0, angle)) continue
      const shift = orient({ x: other.x - at.x, y: other.y - at.y }, -angle)[axis]
      if (Math.abs(shift) < reach && (!best || Math.abs(shift) < Math.abs(best.shift)))
        best = { shift, other }
    }
    if (!best) continue
    const move = orient(axis === 'x' ? { x: best.shift, y: 0 } : { x: 0, y: best.shift }, angle)
    at = { x: at.x + move.x, y: at.y + move.y }
    guides.push([at, { x: best.other.x, y: best.other.y }])
  }
  return { ...at, guides }
}

/** Rectangles that really overlap, not just touch (separating axes). */
export function overlap(a: MapObject, b: MapObject) {
  const pa = corners(a),
    pb = corners(b)
  for (const angle of [a.angle ?? 0, (a.angle ?? 0) + 90, b.angle ?? 0, (b.angle ?? 0) + 90]) {
    const x = pa.map((p) => orient(p, -angle).x),
      y = pb.map((p) => orient(p, -angle).x)
    if (Math.max(...x) - 0.06 < Math.min(...y) || Math.max(...y) - 0.06 < Math.min(...x)) return false
  }
  return true
}

/** Points of neighbouring rooms and walls at the same corner: a shared boundary moves together. */
export function dragCorner(objects: MapObject[], corner: Point, to: Point): MapObject[] {
  const out: MapObject[] = []
  for (const o of objects) {
    if (!o.polygon) continue
    let hit = 0
    const polygon = o.polygon.map((p) => {
      if (Math.hypot(p.x - corner.x, p.y - corner.y) > 0.12) return p
      hit++
      return { x: p.x + to.x - corner.x, y: p.y + to.y - corner.y }
    })
    if (hit)
      out.push({
        ...o,
        polygon,
        x: o.x + ((to.x - corner.x) * hit) / polygon.length,
        y: o.y + ((to.y - corner.y) * hit) / polygon.length,
      })
  }
  return out
}

/** What moves when these are dragged: a seat goes with its desk, a room with its walls. */
export function movers(objects: MapObject[], items: MapObject[]) {
  const ids = new Set(items.map((o) => deskOf(o) ?? o.id))
  for (const o of items) if (o.kind === 'room') for (const w of wallsOf(objects, o.id)) ids.add(w.id)
  return [...ids]
}
export const familyOf = (objects: MapObject[], ids: string[]) => {
  const all = descendants(objects, ids)
  return objects.filter((o) => all.has(o.id))
}
