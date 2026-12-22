import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type Ref,
} from 'react'
import { HStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { Move } from 'lucide-react'
import { orient } from '../frame'
import type { Building, Edge, MapObject, Point, RouteNode } from '../model'
import { inspectable } from '../viewer/catalog'
import {
  bounds,
  cameraFor,
  clamp,
  corners,
  floorGeometry,
  labelsFor,
  projects,
  type Camera,
} from '../viewer/layout'
import { Areas, Furnishings, Label, SeatNumbers, WallTops } from '../viewer/MapView'
import type { Target } from './changes'
import { copyGroup, nearestWall as wallFor, structural, transform, zero } from './geometry'
import {
  applyEdits,
  build,
  changedOf,
  deskOf,
  direction,
  dragCorner,
  edgeKey,
  edgesOf,
  familyOf,
  isClosed,
  isItem,
  kidsOf,
  movers,
  onSegment,
  roomAngle,
  roomAt,
  roomOf,
  seat,
  seatsOn,
  settle,
  shifted,
  snap,
  toLocal,
  toWorld,
  turned,
  wallsAlong,
  type Guide,
  type Stamp,
} from './plan'
import '../viewer/plan.css'

export type Tool =
  | { id: 'select' }
  | { id: 'pan' }
  | { id: 'place'; stamp: Stamp }
  | { id: 'wall' }
  | { id: 'room'; kind: 'room' | 'corridor' }
  | { id: 'door' }
  | { id: 'number'; next: number }
  | { id: 'paths'; isAdding?: boolean }

type Drag =
  | { kind: 'pan' }
  | { kind: 'move'; from: Point; items: MapObject[]; isCopy?: boolean }
  | { kind: 'turn'; item: MapObject }
  | { kind: 'size'; item: MapObject; x: number; y: number }
  | { kind: 'corner'; corner: Point }
  | { kind: 'node'; from: Point; nodes: RouteNode[] }
  | { kind: 'frame'; from: Point }

export interface View {
  zoom: (factor: number) => void
  /** Shows the whole floor, or these objects. */
  fit: (objects?: MapObject[]) => void
  centre: () => Point
}
interface Props {
  building: Building
  /** Another version of the plan, drawn as an outline. */
  compare?: Building
  level: number
  tool: Tool
  selection: string[]
  isSnapping: boolean
  /** Changing `key` brings the object into view. */
  focus?: { at: MapObject | Target; key: number }
  passage?: string
  /** Chosen points of the routes. */
  points: string[]
  /** Passages of the tested route, by `edgeKey`. */
  route?: Set<string>
  select: (ids: string[]) => void
  /** One step of the history. */
  apply: (next: Building, select?: string[]) => void
  pickPassage: (edge: Edge) => void
  pickPoints: (ids: string[]) => void
  addNode: (at: Point) => void
  numbered: (seat: MapObject) => void
  done: (keepTool: boolean) => void
  view: Ref<View>
}

const FURNITURE = ['desk', 'seat', 'chair', 'door']
const path = (points: Point[], closed = true) =>
  'M' + points.map((p) => `${p.x} ${p.y}`).join('L') + (closed ? 'Z' : '')

/** Until the canvas is laid out its size is a guess, and no camera may be kept for it. */
const UNMEASURED = { width: 900, height: 700 }

/** The plan under the editor's hands: the same drawing as on the student's map, with handles over it. */
export function Canvas({
  building,
  compare,
  level,
  tool,
  selection,
  isSnapping,
  focus,
  passage,
  points: picked,
  route,
  select,
  apply,
  pickPassage,
  pickPoints,
  addNode,
  numbered,
  done,
  view: api,
}: Props) {
  const svg = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState(UNMEASURED)
  const bearing = building.bearing
  const objects = useMemo(() => building.objects.filter((o) => o.level === level), [building.objects, level])
  const byId = useMemo(() => new Map(objects.map((o) => [o.id, o])), [objects])
  const geo = useMemo(() => floorGeometry(objects, bearing), [objects, bearing])
  const other = useMemo(
    () =>
      compare &&
      floorGeometry(
        compare.objects.filter((o) => o.level === level),
        bearing
      ),
    [compare, level, bearing]
  )
  const rooms = useMemo(() => objects.filter((o) => o.kind === 'room' || o.kind === 'corridor'), [objects])
  // Flat ends of imported walls are not something to aim at.
  const walls = useMemo(
    () =>
      objects.filter((o) => {
        if (o.kind !== 'wall' || (o.polygon?.length ?? 0) < 2) return false
        const [a, b] = [o.polygon![0], o.polygon!.at(-1)!]
        return Math.hypot(a.x - b.x, a.y - b.y) > 0.25
      }),
    [objects]
  )
  const nodes = useMemo(
    () => (tool.id === 'paths' ? building.nodes.filter((n) => n.level === level) : []),
    [tool.id, building.nodes, level]
  )
  const passages = useMemo(() => {
    const known = new Map(nodes.map((n) => [n.id, n]))
    const seen = new Map<string, { e: Edge; a: RouteNode; b: RouteNode; key: string; isClosed: boolean }>()
    if (known.size)
      for (const e of building.edges) {
        const a = known.get(e.from),
          b = known.get(e.to),
          key = edgeKey(e)
        if (!a || !b) continue
        const had = seen.get(key)
        if (had) had.isClosed ||= isClosed(e)
        else seen.set(key, { e, a, b, key, isClosed: isClosed(e) })
      }
    return [...seen.values()]
  }, [nodes, building.edges])

  const view = { x: size.width / 2, y: size.height / 2, ...size }
  const boxOf = (list: MapObject[]) =>
    bounds(list.flatMap((o) => o.polygon ?? corners(o)).map((p) => orient(p, -bearing)))
  function fit(o?: MapObject | Target): Camera {
    if (!o) return cameraFor(geo.extent, view, 'overview')
    if (!('kind' in o)) return cameraFor({ ...orient(o, -bearing), w: 8, h: 8 }, view, 'room')
    const box = boxOf([o.polygon ? o : (byId.get(o.room ?? '') ?? o)])
    // A floor that is hardly larger than the room is shown whole.
    if (geo.extent.w < box.w + 8 && geo.extent.h < box.h + 8) return cameraFor(geo.extent, view, 'overview')
    return cameraFor({ ...box, w: box.w + 3, h: box.h + 3 }, view, 'room')
  }
  const [camera, setCamera] = useState<Camera | null>(null)
  const cam = camera ?? fit(focus?.at)
  const latest = useRef({ cam, view })
  useLayoutEffect(() => {
    latest.current = { cam, view }
  })
  const [seen, setSeen] = useState(focus?.key)
  if (focus && focus.key !== seen) {
    setSeen(focus.key)
    setCamera(fit(focus.at))
  }
  const [floorSeen, setFloor] = useState(level)
  if (floorSeen !== level) {
    setFloor(level)
    // Another floor keeps the place on the screen unless something on it was asked for.
    if (size !== UNMEASURED && (!focus || focus.at.level !== level)) setCamera(cam)
  }
  useLayoutEffect(() => {
    const el = svg.current!
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight })
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    measure()
    return () => observer.disconnect()
  }, [])

  const [live, setLive] = useState<Map<string, MapObject>>(new Map())
  const [liveNodes, setLiveNodes] = useState<Map<string, RouteNode>>(new Map())
  const [guides, setGuides] = useState<Guide[]>([])
  const [ghost, setGhost] = useState<MapObject[]>([])
  const [points, setPoints] = useState<Point[]>([])
  const [cursor, setCursor] = useState<Point>()
  const [frame, setFrame] = useState<[Point, Point]>()
  const [angle, setAngle] = useState(0)
  const [hover, setHover] = useState<string>()
  const drag = useRef<Drag | null>(null)
  const start = useRef<{ p: Point; id?: string; node?: string; shift: boolean } | null>(null)
  const last = useRef<Point>({ x: 0, y: 0 })
  /** The plan while something is being dragged. */
  const pending = useRef<Building>(null)
  const shift = useRef<Point>(zero)

  const toolKey = tool.id + (tool.id === 'place' ? tool.stamp.id : tool.id === 'room' ? tool.kind : '')
  const [toolSeen, setToolSeen] = useState(toolKey)
  if (toolSeen !== toolKey) {
    setToolSeen(toolKey)
    setPoints([])
    setGhost([])
    setGuides([])
    setAngle(0)
  }

  const project = (p: Point) => projects(cam, orient(p, -bearing), view)
  const local = (e: { clientX: number; clientY: number }) => {
    const r = svg.current!.getBoundingClientRect()
    return { x: e.clientX - r.x, y: e.clientY - r.y }
  }
  const world = (p: Point) => {
    const { cam, view } = latest.current
    return orient({ x: cam.x + (p.x - view.x) / cam.scale, y: cam.y + (p.y - view.y) / cam.scale }, bearing)
  }
  const reach = 9 / cam.scale

  function zoomAt(factor: number, p: Point) {
    const { cam, view } = latest.current
    const scale = clamp(cam.scale * factor, 1, 400)
    const k = 1 / cam.scale - 1 / scale
    const next = { x: cam.x + (p.x - view.x) * k, y: cam.y + (p.y - view.y) * k, scale }
    latest.current.cam = next
    setCamera(next)
  }
  useImperativeHandle(api, () => ({
    zoom: (factor) => zoomAt(factor, { x: latest.current.view.x, y: latest.current.view.y }),
    fit: (list) => {
      if (!list?.length) return setCamera(cameraFor(geo.extent, latest.current.view, 'overview'))
      const box = boxOf(list)
      setCamera(cameraFor({ ...box, w: box.w + 1.5, h: box.h + 1.5 }, latest.current.view, 'point'))
    },
    centre: () => world({ x: latest.current.view.x, y: latest.current.view.y }),
  }))
  useEffect(() => {
    const el = svg.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      zoomAt(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.06 : 0.0027)), local(e))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  })

  /** A desk leads: its seats are picked one by one only when the desk is picked already. */
  function leader(o: MapObject) {
    const id = deskOf(o)
    const desk = id ? byId.get(id) : undefined
    if (desk?.kind !== 'desk') return o
    const first = selection.length === 1 ? byId.get(selection[0]) : undefined
    return first && (first === desk || deskOf(first) === desk.id) ? o : desk
  }
  const chosen = selection.flatMap((id) => live.get(id) ?? byId.get(id) ?? [])
  const single = chosen.length === 1 ? chosen[0] : undefined

  function nearestLine(p: Point, limit: number) {
    let best: { wall: MapObject; hit: ReturnType<typeof onSegment> } | undefined
    for (const wall of walls)
      for (let i = 1; i < wall.polygon!.length; i++) {
        const hit = onSegment(p, wall.polygon![i - 1], wall.polygon![i])
        if (hit.distance < limit && (!best || hit.distance < best.hit.distance)) best = { wall, hit }
      }
    return best
  }
  /** Corners of rooms and walls, then the walls themselves, then right angles to the last point. */
  function catchPoint(p: Point, isFree = !isSnapping): Point {
    let best: Point | undefined
    let near = reach * 1.2
    const candidates = isFree
      ? points.slice(0, 1)
      : [
          ...points.slice(0, 1),
          ...walls.flatMap((w) => [w.polygon![0], w.polygon!.at(-1)!]),
          ...rooms.flatMap((r) => r.polygon ?? []),
        ]
    for (const q of candidates) {
      const d = Math.hypot(q.x - p.x, q.y - p.y)
      if (d < near) {
        near = d
        best = q
      }
    }
    if (best) return { x: best.x, y: best.y }
    if (isFree) return p
    const line = nearestLine(p, reach)
    if (line) return { x: line.hit.x, y: line.hit.y }
    const from = points.at(-1)
    if (!from) return p
    const base = roomAngle(roomAt(rooms, from) ?? rooms[0])
    const q = orient({ x: p.x - from.x, y: p.y - from.y }, -base)
    const far = Math.hypot(q.x, q.y)
    const at = Math.round(Math.atan2(q.y, q.x) / (Math.PI / 4)) * (Math.PI / 4)
    const straight = { x: Math.cos(at) * far, y: Math.sin(at) * far }
    if (Math.hypot(straight.x - q.x, straight.y - q.y) > reach * 1.5) return p
    const d = orient(straight, base)
    return { x: from.x + d.x, y: from.y + d.y }
  }
  const neighbours = (room: MapObject | undefined, own: string[]) =>
    objects.filter((o) => o.kind === 'desk' && o.room === room?.id && !own.includes(o.id))

  /** What a click would put under the pointer. */
  function preview(p: Point, turn = angle): MapObject[] {
    const at = world(p)
    if (tool.id === 'place') {
      const t = tool.stamp
      const room = roomAt(rooms, at)
      let base = roomAngle(room) + turn
      if (t.isWallside && room?.polygon) {
        const [a, b] = edgesOf(room.polygon).reduce((x, y) =>
          onSegment(at, ...y).distance < onSegment(at, ...x).distance ? y : x
        )
        const hit = onSegment(at, a, b)
        if (hit.distance < 1.6) base = direction(at, hit) + turn
      }
      let items = build(building, t, { ...at, angle: base, level })
      const [body] = items
      let lines: Guide[] = []
      if (isSnapping && FURNITURE.includes(body.kind) && !body.anchor) {
        const s = snap(body, room, neighbours(room, []), t.isWallside ? 0.6 : reach)
        items = shifted(items, { x: s.x - body.x, y: s.y - body.y })
        lines = s.guides
      } else if (body.kind === 'seat' && body.anchor)
        items = [{ ...body, angle: byId.get(body.anchor.id)?.angle }]
      items = settle(building.objects, items)
      setGhost(items)
      setGuides(lines)
      return items
    }
    if (tool.id === 'door') {
      const [door] = build(
        building,
        { id: 'door', name: '', kind: 'door', w: 0, h: 0 },
        { ...at, angle: 0, level }
      )
      const near = door.anchor && Math.hypot(door.x - at.x, door.y - at.y) < 40 / cam.scale
      const items = near ? [{ ...door, room: roomAt(rooms, at)?.id }] : []
      setGhost(items)
      return items
    }
    if (tool.id === 'wall' || tool.id === 'room') setCursor(catchPoint(at))
    return []
  }

  function finish(closed: boolean) {
    const ps = points
    setPoints([])
    if (closed ? ps.length < 3 : ps.length < 2) return done(false)
    let items = closed ? roomOf(ps, level) : wallsAlong(ps, level)
    if (tool.id === 'room' && tool.kind === 'corridor')
      items = [{ ...items[0], kind: 'corridor', props: undefined }]
    apply(applyEdits(building, items), closed ? [items[0].id] : items.map((o) => o.id))
    done(false)
  }

  function down(e: PointerEvent<SVGSVGElement>) {
    if (e.button > 1) return
    svg.current!.focus({ preventScroll: true })
    const p = local(e)
    last.current = p
    pending.current = null
    const target = e.target as Element
    const id = target.closest('[data-id]')?.getAttribute('data-id') ?? undefined
    const point = target.closest('[data-node]')?.getAttribute('data-node') ?? undefined
    const handle = target.closest('[data-handle]')?.getAttribute('data-handle')
    start.current = { p, id, node: point, shift: e.shiftKey }
    svg.current!.setPointerCapture(e.pointerId)
    drag.current = { kind: 'pan' }
    // The middle button moves the plan whatever the tool is.
    if (e.button === 1) return
    if (tool.id === 'paths' && e.shiftKey) drag.current = { kind: 'frame', from: world(p) }
    else if (tool.id === 'paths' && point) {
      const ids = picked.includes(point) ? picked : [point]
      drag.current = { kind: 'node', from: world(p), nodes: nodes.filter((n) => ids.includes(n.id)) }
    }
    if (tool.id !== 'select') return
    if (handle && single) {
      if (handle === 'turn') drag.current = { kind: 'turn', item: single }
      else if (handle === 'move') drag.current = { kind: 'move', from: world(p), items: [single] }
      else if (handle.startsWith('corner'))
        drag.current = { kind: 'corner', corner: single.polygon![Number(handle.slice(6))] }
      else {
        const [x, y] = handle.split(',').map(Number)
        drag.current = { kind: 'size', item: single, x, y }
      }
      return
    }
    const o = id ? byId.get(id) : undefined
    if (o && isItem(o)) {
      const top = leader(o)
      // A seat does not slide off its desk: the desk moves with it.
      const own = selection.includes(top.id) || selection.includes(o.id)
      const items = (own ? chosen : [top]).map((c) => byId.get(deskOf(c) ?? '') ?? c)
      if (!e.shiftKey) drag.current = { kind: 'move', from: world(p), items, isCopy: e.altKey }
    } else if (e.shiftKey) drag.current = { kind: 'frame', from: world(p) }
  }

  function carry(next: Building) {
    pending.current = next
    setLive(new Map(changedOf(building.objects, next.objects).map((o) => [o.id, o])))
  }

  function move(e: PointerEvent<SVGSVGElement>) {
    const p = local(e)
    if (!start.current || !drag.current) {
      preview(p)
      const id = (e.target as Element).closest('[data-id]')?.getAttribute('data-id') ?? undefined
      if (id !== hover) setHover(id)
      return
    }
    if (last.current === start.current.p && Math.hypot(p.x - last.current.x, p.y - last.current.y) < 4) return
    const d = drag.current
    const at = world(p)
    const isFree = !isSnapping || e.metaKey || e.ctrlKey
    if (d.kind === 'pan') {
      const { cam } = latest.current
      const next = {
        ...cam,
        x: cam.x - (p.x - last.current.x) / cam.scale,
        y: cam.y - (p.y - last.current.y) / cam.scale,
      }
      latest.current.cam = next
      setCamera(next)
    } else if (d.kind === 'move') {
      const [lead] = d.items
      const ids = movers(building.objects, d.items)
      let to: Point & { guides: Guide[] } = {
        x: lead.x + at.x - d.from.x,
        y: lead.y + at.y - d.from.y,
        guides: [],
      }
      if (lead.kind === 'door' && d.items.length === 1 && !d.isCopy) {
        const door = wallFor(building.objects, { ...lead, x: to.x, y: to.y })
        if (door) carry(applyEdits(building, [door]))
      } else {
        const room = roomAt(rooms, to)
        if (!isFree && (lead.kind === 'desk' || lead.kind === 'chair'))
          to = snap({ ...lead, x: to.x, y: to.y }, room, neighbours(room, ids), reach)
        shift.current = { x: to.x - lead.x, y: to.y - lead.y }
        carry({ ...building, objects: transform(building.objects, ids, shift.current) })
      }
      setGuides(to.guides)
    } else if (d.kind === 'turn') {
      const o = d.item
      let to = direction(o, at) + 90
      const base = roomAngle(byId.get(o.room ?? ''))
      const step = Math.round((to - base) / 15) * 15 + base
      if (!isFree && Math.abs(step - to) < 6) to = step
      carry({ ...building, objects: transform(building.objects, [o.id], zero, to - (o.angle ?? 0)) })
    } else if (d.kind === 'size') {
      const o = d.item
      const q = toLocal(o, at)
      const grow = (axis: 'x' | 'y', sign: number, was: number) =>
        sign ? clamp(Math.round((sign * q[axis] + was / 2) * 20) / 20, 0.2, 20) : was
      const w = grow('x', d.x, o.w!),
        h = grow('y', d.y, o.h!)
      const centre = toWorld(o, { x: (d.x * (w - o.w!)) / 2, y: (d.y * (h - o.h!)) / 2 })
      carry(resized(building, o, { ...centre, w, h }))
    } else if (d.kind === 'corner')
      carry(applyEdits(building, dragCorner(objects, d.corner, catchPoint(at, isFree))))
    else if (d.kind === 'node')
      setLiveNodes(
        new Map(d.nodes.map((n) => [n.id, { ...n, x: n.x + at.x - d.from.x, y: n.y + at.y - d.from.y }]))
      )
    else setFrame([d.from, at])
    last.current = p
  }

  function up(e: PointerEvent<SVGSVGElement>) {
    const from = start.current,
      d = drag.current
    if (!from || !d) return
    start.current = null
    drag.current = null
    setGuides([])
    const isClick = last.current === from.p
    if (frame) {
      const [a, b] = frame.map((p) => orient(p, -bearing))
      const isInside = (o: Point) => {
        const p = orient(o, -bearing)
        return (
          p.x > Math.min(a.x, b.x) &&
          p.x < Math.max(a.x, b.x) &&
          p.y > Math.min(a.y, b.y) &&
          p.y < Math.max(a.y, b.y)
        )
      }
      setFrame(undefined)
      if (tool.id === 'paths') pickPoints(nodes.filter(isInside).map((n) => n.id))
      else
        select(objects.filter((o) => isItem(o) && !byId.has(deskOf(o) ?? '') && isInside(o)).map((o) => o.id))
      return
    }
    if (liveNodes.size) {
      setLiveNodes(new Map())
      apply({ ...building, nodes: building.nodes.map((n) => liveNodes.get(n.id) ?? n) })
      return
    }
    const next = pending.current
    if (next) {
      pending.current = null
      setLive(new Map())
      if (d.kind === 'move' && d.isCopy) {
        const family = familyOf(building.objects, movers(building.objects, d.items))
        const copies = copyGroup(family, level, shift.current, building.objects)
        const ids = d.items.map((o) => copies[family.indexOf(o)].id)
        apply({ ...building, objects: building.objects.concat(copies) }, ids)
      } else apply(next, d.kind === 'move' ? d.items.map((o) => o.id) : undefined)
      return
    }
    if (!isClick || e.button === 1) return
    const at = world(from.p)
    if (tool.id === 'pan') return
    if (tool.id === 'place' || tool.id === 'door') {
      const items = preview(from.p)
      if (!items.length) return
      const own = new Set(items.map((o) => o.id))
      apply(
        applyEdits(building, items),
        items.filter((o) => !o.anchor || !own.has(o.anchor.id)).map((o) => o.id)
      )
      setGhost([])
      done(e.shiftKey)
      return
    }
    if (tool.id === 'wall' || tool.id === 'room') {
      const p = catchPoint(at)
      const [first] = points
      if (tool.id === 'room' && points.length > 2 && Math.hypot(p.x - first.x, p.y - first.y) < reach)
        return finish(true)
      const end = points.at(-1)
      if (end && Math.hypot(p.x - end.x, p.y - end.y) < 0.05) return finish(tool.id === 'room')
      setPoints([...points, p])
      return
    }
    if (tool.id === 'paths') {
      if (from.node) {
        const id = from.node
        if (!from.shift) return pickPoints([id])
        return pickPoints(picked.includes(id) ? picked.filter((v) => v !== id) : [...picked, id])
      }
      let best: (typeof passages)[number] | undefined
      let near = 10 / cam.scale
      for (const v of passages) {
        const hit = onSegment(at, v.a, v.b)
        if (hit.distance < near) {
          near = hit.distance
          best = v
        }
      }
      if (tool.isAdding) addNode(best ? onSegment(at, best.a, best.b) : at)
      else if (best) pickPassage(best.e)
      return
    }
    const o = from.id ? byId.get(from.id) : undefined
    if (tool.id === 'number') {
      if (o?.kind === 'seat') numbered(o)
      return
    }
    if (o && isItem(o)) {
      const top = leader(o)
      if (from.shift)
        select(selection.includes(top.id) ? selection.filter((id) => id !== top.id) : [...selection, top.id])
      else select([top.id])
      return
    }
    const wall = nearestLine(at, 5 / cam.scale)
    if (wall) return select([wall.wall.id])
    const room = roomAt(rooms, at)
    select(room && selection[0] !== room.id ? [room.id] : [])
  }

  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.defaultPrevented || (e.target as Element).closest?.('input,textarea,[role=dialog],[role=menu]'))
        return
      if (e.key === 'Enter' && points.length) {
        e.preventDefault()
        finish(tool.id === 'room')
      } else if (e.key === 'Escape' && points.length) {
        e.preventDefault()
        setPoints([])
      } else if ((e.key === 'Backspace' || e.key === 'Delete') && points.length) {
        e.preventDefault()
        setPoints(points.slice(0, -1))
      } else if (e.code === 'KeyR' && !e.metaKey && !e.ctrlKey && tool.id === 'place') {
        e.preventDefault()
        setAngle((v) => (v + 90) % 360)
        if (ghost[0]) setGhost(turned(ghost, 90, ghost[0]))
      }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })

  const isCopying = drag.current?.kind === 'move' && drag.current.isCopy
  // The originals stay under a copy that is being dragged out, so it needs keys of its own.
  const moving = isCopying
    ? [...live.values()].map((o) => ({ ...o, id: o.id + ':copy' }))
    : [...live.values()]
  const furniture = [
    ...geo.furniture.filter((o) => !live.has(o.id) || isCopying),
    ...[...moving, ...ghost].filter((o) => FURNITURE.includes(o.kind)),
  ].sort((a, b) => Number(a.kind === 'seat') - Number(b.kind === 'seat'))
  const flying = [...moving, ...ghost].filter((o) => !FURNITURE.includes(o.kind) && isItem(o))
  const labels = labelsFor(geo, cam, size, view).filter((l) => !live.has(l.o.id))
  const labelled = new Set(labels.map((l) => l.o.id))
  // Whatever has no room for its landmark can still be found and picked.
  const unseen =
    cam.scale > 4 && tool.id !== 'paths'
      ? objects.filter(
          (o) => isItem(o) && !FURNITURE.includes(o.kind) && !labelled.has(o.id) && !live.has(o.id)
        )
      : []
  const pointsNow = cursor && points.length ? [...points, cursor] : points
  const [from, to] = [pointsNow.at(-2), pointsNow.at(-1)]
  const measure = from && to ? Math.hypot(to.x - from.x, to.y - from.y) : 0
  const outline = (o: MapObject) => (o.polygon ?? corners(o)).map(project)
  const isSelecting = tool.id === 'select'
  const sizeable =
    isSelecting && single && ['desk', 'chair'].includes(single.kind) && single.w && single.h
      ? single
      : undefined
  const turnable = sizeable
  const lifted = turnable && project(toWorld(turnable, { x: 0, y: -turnable.h! / 2 - 24 / cam.scale }))
  const shaped = isSelecting && single && structural(single) && single.polygon ? single : undefined
  const isSizing = drag.current?.kind === 'size' && sizeable
  const step = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200].filter((n) => n * cam.scale <= 76).at(-1) ?? 0.1

  return (
    <section
      className={
        'plan-surface editor-plan is-' + tool.id + (tool.id === 'paths' && tool.isAdding ? ' is-adding' : '')
      }
      aria-label="План этажа"
    >
      <svg
        ref={svg}
        className="v-map"
        role="application"
        aria-label="План этажа"
        tabIndex={0}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => {
          start.current = null
          drag.current = null
          pending.current = null
          setLive(new Map())
          setLiveNodes(new Map())
          setFrame(undefined)
        }}
        onPointerLeave={() => {
          setHover(undefined)
          if (!start.current) setGhost([])
        }}
        onDoubleClick={() => {
          if (points.length) finish(tool.id === 'room')
        }}
      >
        <g
          transform={`translate(${view.x} ${view.y}) scale(${cam.scale}) translate(${-cam.x} ${-cam.y}) rotate(${-bearing})`}
        >
          <Areas items={geo.areas} />
          <WallTops d={geo.walls} scale={cam.scale} />
          <g className={tool.id === 'paths' ? 'editor-quiet' : undefined}>
            <Furnishings items={furniture} scale={cam.scale} selected={undefined} />
          </g>
          {other && (
            <g className="editor-compare" strokeWidth={1.5 / cam.scale}>
              <path d={other.walls} />
              {[...other.areas, ...other.furniture.filter((o) => o.kind === 'desk' || o.kind === 'door')].map(
                (o) => (
                  <path key={o.id} d={path(corners(o))} />
                )
              )}
            </g>
          )}
        </g>
        {tool.id !== 'paths' && (
          <>
            {labels.map((l) => (
              <Label key={l.o.id} b={building} l={l} hover={hover === l.o.id && inspectable(l.o)} />
            ))}
            {unseen.map((o) => {
              const p = project(o)
              return <circle key={o.id} data-id={o.id} cx={p.x} cy={p.y} r={5} className="editor-dot" />
            })}
            <SeatNumbers
              items={furniture.map((o) => (o.kind === 'seat' && !o.name ? { ...o, name: '?' } : o))}
              project={project}
              scale={cam.scale}
              selected={single?.kind === 'seat' ? single.id : undefined}
            />
          </>
        )}
        {passages.map(({ a, b, key, isClosed }) => {
          const p = project(liveNodes.get(a.id) ?? a),
            q = project(liveNodes.get(b.id) ?? b)
          return (
            <line
              key={key}
              className="editor-passage"
              data-closed={isClosed || undefined}
              data-picked={passage === key || undefined}
              data-route={route?.has(key) || undefined}
              x1={p.x}
              y1={p.y}
              x2={q.x}
              y2={q.y}
            />
          )
        })}
        {nodes.map((n) => {
          const p = project(liveNodes.get(n.id) ?? n)
          return (
            <g
              key={n.id}
              data-node={n.id}
              className="editor-node"
              data-picked={picked.includes(n.id) || undefined}
              data-private={n.private || undefined}
            >
              <circle cx={p.x} cy={p.y} r={10} fill="transparent" stroke="none" />
              <circle cx={p.x} cy={p.y} r={picked.includes(n.id) ? 7 : 4.5} />
            </g>
          )
        })}
        {flying.map((o) => {
          const p = project(o)
          return <circle key={o.id} cx={p.x} cy={p.y} r={12} className="editor-pin" />
        })}
        {hover && isSelecting && !live.size && byId.get(hover) && isItem(byId.get(hover)!) && (
          <path className="editor-hover" d={path(outline(leader(byId.get(hover)!)))} />
        )}
        {ghost.length > 0 && <path className="editor-outline" d={path(outline(ghost[0]))} />}
        {tool.id !== 'paths' &&
          chosen
            .filter((o) => o.kind !== 'seat')
            .map((o) => (
              <path
                key={o.id}
                className={'editor-outline' + (o.polygon ? ' is-area' : '')}
                d={path(outline(o), o.kind !== 'wall')}
              />
            ))}
        {guides.map(([a, b], i) => (
          <line key={i} className="editor-guide" {...line(project(a), project(b))} />
        ))}
        {turnable && lifted && (
          <g data-handle="turn" className="editor-turn">
            <line {...line(project(toWorld(turnable, { x: 0, y: -turnable.h! / 2 })), lifted)} />
            <circle cx={lifted.x} cy={lifted.y} r={14} fill="transparent" stroke="none" />
            <circle cx={lifted.x} cy={lifted.y} r={6} />
          </g>
        )}
        {sizeable &&
          [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ].map(([x, y]) => {
            const p = project(toWorld(sizeable, { x: (x * sizeable.w!) / 2, y: (y * sizeable.h!) / 2 }))
            return (
              <g key={`${x},${y}`} data-handle={`${x},${y}`} className="editor-size">
                <rect x={p.x - 11} y={p.y - 11} width={22} height={22} fill="transparent" stroke="none" />
                <rect x={p.x - 5} y={p.y - 5} width={10} height={10} rx={3} />
              </g>
            )
          })}
        {shaped && (
          <>
            {shaped.polygon!.map((v, i) => {
              const p = project(v)
              return (
                <g key={i} data-handle={'corner' + i} className="editor-size">
                  <circle cx={p.x} cy={p.y} r={13} fill="transparent" stroke="none" />
                  <circle cx={p.x} cy={p.y} r={5.5} />
                </g>
              )
            })}
            <g
              data-handle="move"
              className="editor-shift"
              transform={`translate(${project(shaped).x} ${project(shaped).y + (shaped.kind === 'wall' ? 0 : 30)})`}
            >
              <circle r={13} />
              <Move x={-8} y={-8} width={16} height={16} />
            </g>
          </>
        )}
        {isSizing && (
          <text className="editor-measure" {...project(isSizing)}>
            {isSizing.w!.toFixed(2)} × {isSizing.h!.toFixed(2)} м
          </text>
        )}
        {pointsNow.length > 0 && (
          <g>
            <path className="editor-line" d={path(pointsNow.map(project), false)} />
            {points.map((p, i) => {
              const q = project(p)
              return (
                <circle
                  key={i}
                  cx={q.x}
                  cy={q.y}
                  r={i || tool.id === 'wall' ? 4 : 7}
                  className="editor-point"
                />
              )
            })}
          </g>
        )}
        {measure > 0 && cursor && (
          <text className="editor-measure" x={project(cursor).x} y={project(cursor).y - 18}>
            {measure.toFixed(2).replace('.', ',')} м
          </text>
        )}
        {frame && (
          <rect
            className="editor-frame"
            x={Math.min(project(frame[0]).x, project(frame[1]).x)}
            y={Math.min(project(frame[0]).y, project(frame[1]).y)}
            width={Math.abs(project(frame[0]).x - project(frame[1]).x)}
            height={Math.abs(project(frame[0]).y - project(frame[1]).y)}
          />
        )}
      </svg>
      <HStack className="v-scale" gap={2} vAlign="center">
        <svg width={step * cam.scale + 2} height="8" aria-hidden="true">
          <path
            d={'M1 2v5h' + step * cam.scale + 'v-5'}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          />
        </svg>
        <Text type="supporting">{step} м</Text>
      </HStack>
    </section>
  )
}

const line = (a: Point, b: Point) => ({ x1: a.x, y1: a.y, x2: b.x, y2: b.y })

/** Another size of an object; the seats of a desk are laid out again. */
export function resized(b: Building, o: MapObject, size: Partial<MapObject>): Building {
  const props = o.props?.templateId ? { ...o.props, templateOverride: 'true' } : o.props
  const body = { ...o, ...size, props }
  if (o.kind !== 'desk' || !o.w || !o.h) return applyEdits(b, [body])
  const kids = kidsOf(b.objects, o.id)
  const [left, right] = [seatsOn(o, kids, 'left').length, seatsOn(o, kids, 'right').length]
  return applyEdits(b, [body, ...seat(body, o, kids, left, right)])
}
