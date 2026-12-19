import type { Anchor, Building, MapObject as Item, Point } from '../model'

export const uid = () => crypto.randomUUID()
export const round = (n: number) => +n.toFixed(5)
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
export const heading = (a: Point, b: Point) => (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI
export const plus = (p: Point, d: Point) => ({ x: round(p.x + d.x), y: round(p.y + d.y) })
export const minus = (p: Point, d: Point) => ({ x: round(p.x - d.x), y: round(p.y - d.y) })
export const zero = { x: 0, y: 0 }
export const structural = (o: Item) => ['room', 'corridor', 'wall'].includes(o.kind)
export function rotate(p: Point, degrees: number, center: Point = zero): Point {
  const rad = (degrees * Math.PI) / 180
  const { x, y } = minus(p, center)
  return plus(center, { x: x * Math.cos(rad) - y * Math.sin(rad), y: x * Math.sin(rad) + y * Math.cos(rad) })
}

export function outline(o: Item): Point[] {
  if (o.polygon?.length) return o.polygon
  const w = (o.w || 0.6) / 2,
    h = (o.h || 0.6) / 2
  return [
    [-w, -h],
    [w, -h],
    [w, h],
    [-w, h],
  ].map(([x, y]) => rotate(plus(o, { x, y }), o.angle || 0, o))
}
export function bounds(points: Point[]) {
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity
  for (const p of points.length ? points : [zero]) {
    left = Math.min(left, p.x)
    right = Math.max(right, p.x)
    top = Math.min(top, p.y)
    bottom = Math.max(bottom, p.y)
  }
  return {
    x: (left + right) / 2,
    y: (top + bottom) / 2,
    w: right - left,
    h: bottom - top,
    left,
    right,
    top,
    bottom,
  }
}
// During a drag every frame starts from the same immutable object list.
// Cache only the latest index so earlier undo snapshots remain lightweight.
let index: { objects: Item[]; byId: Map<string, Item>; rooms: Item[] } | undefined
function lookup(objects: Item[]) {
  if (index?.objects !== objects) {
    const byId = new Map<string, Item>()
    const rooms: Item[] = []
    for (const o of objects) {
      byId.set(o.id, o)
      if (o.kind === 'room') rooms.push(o)
    }
    index = { objects, byId, rooms }
  }
  return index
}

export function roomAt(objects: Item[], level: number, p: Point) {
  return lookup(objects).rooms.find((o) => {
    if (o.kind !== 'room' || level !== o.level) return false
    const points = outline(o)
    let inside = false,
      a = points[points.length - 1]
    for (const b of points) {
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
      a = b
    }
    return inside
  })?.id
}

const lineAngle = (o: Item) => (o.polygon?.length === 2 ? heading(o.polygon[0], o.polygon[1]) : o.angle || 0)

export function attach(child: Item, parent: Item, kind: Anchor['kind'], vertex = 0): Item {
  const origin = kind === 'wall' ? outline(parent)[0] : parent
  const offset = rotate(minus(child, origin), -lineAngle(parent))
  if (kind === 'corner') {
    offset.x = vertex
    offset.y = 0
  }
  if (kind === 'wall' && child.kind === 'door') {
    offset.y = 0
    const [a, b] = outline(parent)
    const half = (child.w || 1) / 2
    offset.x = Math.min(Math.max(half, offset.x), distance(a, b) - half)
  }
  return follow({ ...child, anchor: { kind, id: parent.id, ...offset } }, parent)
}

function follow(o: Item, parent: Item, turn = 0) {
  const anchor = o.anchor!
  const origin = anchor.kind === 'wall' ? outline(parent)[0] : parent
  const position =
    anchor.kind === 'corner' ? outline(parent)[anchor.x] : plus(origin, rotate(anchor, lineAngle(parent)))
  if (!position || (anchor.kind === 'wall' && anchor.x > distance(...wallEnds(parent)))) return o
  const angle = o.kind === 'door' ? lineAngle(parent) : (o.angle || 0) + turn
  return { ...rigid(o, minus(position, o), angle - (o.angle || 0), o), level: parent.level }
}

function wallEnds(parent: Item): [Point, Point] {
  const [a, b] = outline(parent)
  return [a, b]
}

export function nearestWall(objects: Item[], door: Item) {
  let best: Item | undefined,
    d = Infinity
  for (const wall of objects) {
    if (
      wall.kind !== 'wall' ||
      wall.level !== door.level ||
      wall.polygon?.length !== 2 ||
      distance(...wallEnds(wall)) < (door.w || 1)
    )
      continue
    const [a, b] = wall.polygon
    if (
      door.x < Math.min(a.x, b.x) - 1.5 ||
      door.x > Math.max(a.x, b.x) + 1.5 ||
      door.y < Math.min(a.y, b.y) - 1.5 ||
      door.y > Math.max(a.y, b.y) + 1.5
    )
      continue
    const attached = attach(door, wall, 'wall')
    if (distance(door, attached) < d) {
      best = attached
      d = distance(door, attached)
    }
  }
  return d <= 1.5 ? best : undefined
}

function rigid(o: Item, delta: Point, turn = 0, center: Point = o): Item {
  const transform = (p: Point) => plus(rotate(p, turn, center), delta)
  return {
    ...o,
    ...transform(o),
    angle: round(((o.angle || 0) + turn + 360) % 360),
    polygon: o.polygon?.map(transform),
  }
}

export function descendants(objects: Item[], ids: string[]) {
  const affected = new Set(ids)
  let changed = true
  while (changed) {
    changed = false
    for (const o of objects) {
      if (o.anchor && affected.has(o.anchor.id) && !affected.has(o.id)) {
        affected.add(o.id)
        changed = true
      }
    }
  }
  return affected
}

// Recompute children from the original rigid frame. An orphan keeps its old anchor ID for review.
export function update(objects: Item[], edits: Item[]): Item[] {
  const { byId: before } = lookup(objects)
  const edited = new Map(edits.map((o) => [o.id, o]))
  const resolved = new Map<string, Item>()
  function visit(o: Item): Item {
    if (!o.anchor && !edited.has(o.id)) return o
    const known = resolved.get(o.id)
    if (known) return known
    let next = edited.get(o.id) || o
    resolved.set(o.id, next)
    const parent = next.anchor && before.get(next.anchor.id)
    if (parent && next.anchor) {
      const current = visit(parent)
      if (!edited.has(o.id) && parent !== current) {
        if (next.anchor.kind === 'corner' && outline(parent).length !== outline(current).length) {
          const old = outline(parent)[next.anchor.x]
          const index = old ? outline(current).findIndex((p) => distance(old, p) < 1e-5) : -1
          next = { ...next, anchor: { ...next.anchor, x: index } }
        }
        next = follow(next, current, lineAngle(current) - lineAngle(parent))
      } else if (edited.has(o.id) && (distance(o, next) > 0 || o.anchor !== next.anchor || o.kind === 'door'))
        next = attach(next, current, next.anchor.kind, next.anchor.x)
    }
    if (
      next !== o &&
      !structural(next) &&
      next.kind !== 'door' &&
      (distance(next, o) > 0 || next.level !== o.level)
    )
      next = { ...next, room: roomAt(objects, next.level, next) }
    resolved.set(o.id, next)
    return next
  }
  const result = objects.map(visit)
  if (edits.some((o) => o.kind === 'room')) {
    return result.map((o, i) =>
      o !== objects[i] && !structural(o) && o.kind !== 'door' ? { ...o, room: roomAt(result, o.level, o) } : o
    )
  }
  return result
}

export function transform(objects: Item[], ids: string[], delta: Point, turn = 0) {
  const selected = new Set(ids)
  const items = objects.filter((o) => selected.has(o.id))
  const center = bounds(items.flatMap(outline))
  // A selected child follows its selected parent only once.
  const { byId } = lookup(objects)
  const roots = items.filter((o) => {
    const seen = new Set<string>()
    let parent = o.anchor?.id
    while (parent && !seen.has(parent)) {
      if (selected.has(parent)) return false
      seen.add(parent)
      parent = byId.get(parent)?.anchor?.id
    }
    return true
  })
  return update(
    objects,
    roots.map((o) => rigid(o, delta, turn, center))
  )
}

export function align(objects: Item[], ids: string[], axis: 'x' | 'y', distribute: boolean) {
  const selected = new Set(ids)
  const items = objects.filter((o) => selected.has(o.id)).sort((a, b) => a[axis] - b[axis])
  const min = items[0][axis],
    span = items[items.length - 1][axis] - min
  return update(
    objects,
    items.map((o, i) =>
      rigid(o, { ...zero, [axis]: min + span * (distribute ? i / (items.length - 1) : 0.5) - o[axis] })
    )
  )
}

export function copyGroup(
  items: Item[],
  level: number,
  delta: Point,
  floor: Item[] = [],
  asTemplate = false
) {
  const remap = new Map(items.map((o) => [o.id, uid()]))
  const groups = new Map<string, string>()
  return items.map((o) => {
    const moved = rigid(o, delta)
    const props = { ...o.props }
    if (props.templateGroup) {
      if (!groups.has(props.templateGroup)) groups.set(props.templateGroup, uid())
      props.templateGroup = groups.get(props.templateGroup)!
    }
    if (asTemplate)
      for (const key of Object.keys(props))
        if (key.startsWith('template') || /^(booking|target|provider|category|isu|source)(id)?$/i.test(key))
          delete props[key]
    if (props.connects)
      props.connects = props.connects
        .split(',')
        .map((id) => remap.get(id))
        .filter(Boolean)
        .join(',')
    const anchor =
      o.anchor && remap.has(o.anchor.id) ? { ...o.anchor, id: remap.get(o.anchor.id)! } : undefined
    return {
      ...moved,
      id: remap.get(o.id)!,
      level,
      anchor,
      props,
      source: undefined,
      isu: undefined,
      booking: undefined,
      name: o.kind === 'seat' || o.kind === 'room' ? '' : o.name,
      room: (o.room && remap.get(o.room)) || (!structural(o) ? roomAt(floor, level, moved) : undefined),
    }
  })
}

export function removeObjects(building: Building, ids: string[]) {
  return { ...building, objects: building.objects.filter((o) => !ids.includes(o.id)) }
}
