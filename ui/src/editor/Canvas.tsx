import { orient } from '../frame'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent, MutableRefObject } from 'react'
import { Crosshair, Minus, Plus, Scan } from 'lucide-react'
import type { Building, Edge, MapObject as Item, Point } from '../model'
import { closed } from '../viewer/routes'
import { symbol } from '../viewer/MapView'
import { bounds, distance, minus, outline, plus, structural, transform, update, zero } from './geometry'
import { label } from './library'
import { inView, pickWall, wallPath } from './rendering'

interface Props {
  b: Building
  overlay?: Building
  level: number
  ids: string[]
  select: (ids: string[]) => void
  tool: string
  graph: boolean
  path?: Edge[]
  snap: boolean
  save: (b: Building) => void
  place: (p: Point) => void
  focus?: Point
  center: MutableRefObject<Point>
}
interface Gesture {
  kind: 'pan' | 'move' | 'box' | 'vertex' | 'node' | 'place'
  start: Point
  pixel: Point
  center: Point
  ids: string[]
  vertex?: number
  current?: Point
  draft?: Building
  guides?: Partial<Point>
}

function Shape({ o, b, z, active }: { o: Item; b: Building; z: number; active: boolean }) {
  const w = o.w || 0.6,
    h = o.h || 0.6,
    k = o.kind,
    def = b.types[k]
  const ink = active ? '#315bfd' : '#60758c'
  const color = /^#[0-9a-f]{6}$/i.test(def?.color || '') ? def.color : '#5374bf'
  const points = outline(o)
    .map((p) => p.x + ',' + p.y)
    .join(' ')
  const Icon = symbol(b, k)
  const size = Math.min(w, h) * 0.74
  const t = 1 / z
  return (
    <g data-item={o.id} stroke={ink} strokeWidth={active ? 2 * t : t}>
      <title>
        {label(b, k)} {o.name}
      </title>
      {k === 'wall' ? (
        <>
          <polyline points={points} fill="none" strokeWidth={Math.max(0.14, 3 * t)} />
          <polyline points={points} fill="none" stroke="transparent" strokeWidth={10 * t} />
        </>
      ) : structural(o) || o.polygon?.length ? (
        <>
          <polygon points={points} fill={active ? '#e7efff' : k === 'corridor' ? '#edf1f7' : '#fff'} />
          <text
            transform={`rotate(${b.bearing} ${o.x} ${o.y})`}
            x={o.x}
            y={o.y}
            fontSize={Math.min(0.6, 15 * t)}
            stroke="none"
            fill="#435676"
          >
            {o.name}
          </text>
        </>
      ) : (
        <g transform={`translate(${o.x} ${o.y}) rotate(${o.angle || 0})`}>
          {k === 'seat' ? (
            <>
              <rect
                x={o.props?.side === 'right' ? w * 0.34 : -w * 0.54}
                y={-h * 0.36}
                width={w * 0.2}
                height={h * 0.72}
                rx=".07"
                fill="#24478e"
                stroke="none"
              />
              <ellipse rx={w * 0.44} ry={h * 0.46} fill={active ? '#1737ab' : '#4770cc'} stroke="white" />
              <text
                transform={`rotate(${b.bearing - (o.angle || 0)})`}
                fill="#fff"
                stroke="none"
                fontSize={Math.min(w, h) * 0.47}
              >
                {o.name || '?'}
              </text>
            </>
          ) : k === 'chair' ? (
            <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={w * 0.38} fill="#b9c9d6" />
          ) : k === 'desk' || k === 'door' ? (
            <>
              <rect
                x={-w / 2}
                y={-h / 2}
                width={w}
                height={h}
                rx=".08"
                fill={k === 'door' ? '#b8f1dc' : '#ffe6c0'}
              />
              {k === 'door' && (
                <path
                  d={`M${-w / 2} 0v${-w}a${w} ${w} 0 0 1 ${w} ${w}`}
                  fill="none"
                  strokeDasharray=".09 .05"
                />
              )}
            </>
          ) : (
            <>
              <rect x={-w / 2} y={-h / 2} width={w} height={h} rx=".08" fill={color} />
              <Icon
                transform={`rotate(${b.bearing - (o.angle || 0)})`}
                x={-size / 2}
                y={-size / 2}
                width={size}
                height={size}
                stroke="white"
                strokeWidth={2}
              />
            </>
          )}
          {active && (
            <rect
              x={-w / 2 - 3 * t}
              y={-h / 2 - 3 * t}
              width={w + 6 * t}
              height={h + 6 * t}
              rx={3 * t}
              fill="none"
              stroke="#315bfd"
            />
          )}
        </g>
      )}
    </g>
  )
}

function constrain(p: Point, others: Item[], zoom: number) {
  const guides: Partial<Point> = {}
  const point = { ...p }
  for (const key of ['x', 'y'] as const) {
    let best = Math.min(6 / zoom, 0.25)
    for (const o of others) {
      const diff = Math.abs(p[key] - o[key])
      if (diff < best) {
        guides[key] = o[key]
        best = diff
      }
    }
    point[key] = guides[key] ?? Math.round(p[key] * 10) / 10
  }
  return { guides, point }
}

const layer = (o: Item) =>
  ['corridor', 'room', 'wall', 'door', 'desk'].indexOf(o.kind) < 0
    ? 5
    : ['corridor', 'room', 'wall', 'door', 'desk'].indexOf(o.kind)
const clamp = (zoom: number) => Math.max(0.25, Math.min(600, zoom))
export default function Canvas({
  b,
  overlay,
  ids,
  level,
  tool,
  snap,
  graph,
  path,
  select,
  place,
  save,
  focus,
  center,
}: Props) {
  const ref = useRef<SVGSVGElement>(null)
  const [size, resize] = useState({ w: 800, h: 600 })
  const [camera, set] = useState({ ...zero, z: 24 })
  const [drag, dragTo] = useState<Gesture>()
  const { w, h } = size,
    z = camera.z
  const scene = drag?.draft || b
  const floor = useMemo(
    () => scene.objects.filter((o) => o.level === level).sort((a, b) => layer(a) - layer(b)),
    [scene.objects, level]
  )
  const selectedIds = useMemo(() => new Set(ids), [ids])
  const visible = useMemo(() => {
    const within = inView(camera, (Math.hypot(w, h) + 60) / z, (Math.hypot(w, h) + 60) / z)
    const walls: Item[] = [],
      shapes: Item[] = []
    for (const o of floor) {
      if (!within(o)) continue
      if (o.kind === 'wall' && !selectedIds.has(o.id)) walls.push(o)
      else shapes.push(o)
    }
    const areas = shapes.filter((o) => layer(o) < 2)
    const items = shapes.filter((o) => layer(o) >= 2)
    return { walls, areas, items, path: wallPath(walls) }
  }, [floor, camera, selectedIds, w, h, z])
  const world = (p: Point) => ({ x: camera.x + (p.x - w / 2) / z, y: camera.y + (p.y - h / 2) / z })
  const pixel = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect()
    return plus(
      { x: w / 2, y: h / 2 },
      orient({ x: e.clientX - r.left - w / 2, y: e.clientY - r.top - h / 2 }, b.bearing)
    )
  }
  function fit(selection = false) {
    const points = floor.filter((o) => !selection || ids.includes(o.id)).flatMap(outline)
    const box = bounds(points.map((p) => orient(p, -b.bearing)))
    const r = ref.current!.getBoundingClientRect()
    set({
      ...orient(box, b.bearing),
      z: clamp(Math.min((r.width - 72) / Math.max(3, box.w), (r.height - 90) / Math.max(3, box.h))),
    })
  }
  useLayoutEffect(() => {
    const svg = ref.current!
    const observer = new ResizeObserver(() => resize({ w: svg.clientWidth, h: svg.clientHeight }))
    observer.observe(svg)
    fit()
    return () => observer.disconnect()
  }, [b.id, level])
  useLayoutEffect(() => {
    if (focus) set((c) => ({ x: focus.x, y: focus.y, z: Math.max(c.z, 52) }))
  }, [focus])
  useLayoutEffect(() => {
    center.current = { x: camera.x, y: camera.y }
    const svg = ref.current!
    function wheel(e: WheelEvent) {
      e.preventDefault()
      const a = world(pixel(e)),
        next = clamp(z * Math.exp(-e.deltaY * 0.0025))
      set({ x: a.x + ((camera.x - a.x) * z) / next, y: a.y + ((camera.y - a.y) * z) / next, z: next })
    }
    svg.addEventListener('wheel', wheel, { passive: false })
    return () => svg.removeEventListener('wheel', wheel)
  }, [camera, size])

  function down(e: PointerEvent<SVGSVGElement>) {
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    const px = pixel(e),
      start = world(px)
    const gesture: Gesture = { kind: 'pan', pixel: px, start, center: camera, ids }
    const el = (e.target as Element).closest<SVGElement>('[data-item]')
    const id = (e.target as Element).hasAttribute('data-walls')
      ? pickWall(visible.walls, start)?.id
      : el?.dataset.item
    if (e.button === 0 && tool !== 'pan') {
      if (tool) gesture.kind = 'place'
      else if (id && (!graph || el?.dataset.node)) {
        const selected =
          e.shiftKey && !graph
            ? ids.includes(id)
              ? ids.filter((i) => i !== id)
              : [...ids, id]
            : ids.includes(id)
              ? ids
              : [id]
        gesture.ids = selected
        gesture.kind = graph ? 'node' : el?.dataset.vertex !== undefined ? 'vertex' : 'move'
        gesture.vertex = Number(el?.dataset.vertex)
        select(selected)
      } else {
        gesture.kind = e.shiftKey ? 'box' : 'pan'
        if (!e.shiftKey) select([])
      }
    }
    dragTo(gesture)
  }

  function move(e: PointerEvent<SVGSVGElement>) {
    if (!drag) return
    const px = pixel(e),
      p = world(px)
    if (drag.kind === 'pan') {
      set({ x: drag.center.x - (px.x - drag.pixel.x) / z, y: drag.center.y - (px.y - drag.pixel.y) / z, z })
      return
    }
    if (drag.kind === 'box') {
      dragTo({ ...drag, current: p })
      return
    }
    if (distance(px, drag.pixel) < 2 && !drag.draft) return
    const moving = new Set(drag.ids)
    const item = b.objects.find((o) => moving.has(o.id))
    const offset = drag.kind === 'move' && item ? minus(item, drag.start) : zero
    const goal = plus(p, offset)
    const { point, guides } =
      snap && !e.altKey
        ? constrain(
            goal,
            b.objects.filter((o) => o.level === level && !moving.has(o.id)),
            z
          )
        : { point: goal, guides: {} }
    let draft: Building | undefined
    if (drag.kind === 'node')
      draft = { ...b, nodes: b.nodes.map((n) => (drag.ids.includes(n.id) ? { ...n, ...point } : n)) }
    if (drag.kind === 'move' && item)
      draft = { ...b, objects: transform(b.objects, drag.ids, minus(point, item)) }
    if (drag.kind === 'vertex' && item) {
      const polygon = outline(item).map((v, i) => (i === drag.vertex ? point : v))
      draft = { ...b, objects: update(b.objects, [{ ...item, polygon }]) }
    }
    dragTo({ ...drag, guides, draft })
  }
  function up(e: PointerEvent<SVGSVGElement>) {
    if (!drag) return
    const p = world(pixel(e))
    if (drag.kind === 'place') place(snap && !e.altKey ? constrain(p, floor, z).point : p)
    if (drag.kind === 'box') {
      const box = bounds([drag.start, p])
      select(
        (graph ? b.nodes : floor.filter((o) => !structural(o)))
          .filter(
            (o) =>
              o.level === level && o.x >= box.left && o.x <= box.right && o.y >= box.top && o.y <= box.bottom
          )
          .map((o) => o.id)
      )
    }
    if (drag.draft) save(drag.draft)
    dragTo(undefined)
  }
  const box = drag?.current && bounds([drag.start, drag.current])
  const grid = z < 12 ? 5 : 1
  const nodes = useMemo(() => new Map(scene.nodes.map((n) => [n.id, n])), [scene.nodes])
  const scale = z < 15 ? 10 : z < 35 ? 5 : z < 170 ? 1 : 0.25
  return (
    <div className="ed-stage">
      <svg
        ref={ref}
        className="ed-map"
        style={{ cursor: tool === 'pan' ? 'grab' : tool ? 'crosshair' : drag ? 'grabbing' : 'default' }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => dragTo(undefined)}
        onContextMenu={(e) => e.preventDefault()}
      >
        <defs>
          <pattern id="ed-grid" patternUnits="userSpaceOnUse" width={grid} height={grid}>
            <path d={`M0 ${grid}V0H${grid}`} stroke="#cdd7e3" strokeWidth={1.4 / z} fill="none" />
          </pattern>
        </defs>
        <g
          transform={`translate(${w / 2} ${h / 2}) scale(${z}) rotate(${-b.bearing}) translate(${-camera.x} ${-camera.y})`}
          textAnchor="middle"
          dominantBaseline="central"
        >
          <rect
            x={camera.x - Math.hypot(w, h) / z}
            y={camera.y - Math.hypot(w, h) / z}
            width={(2 * Math.hypot(w, h)) / z}
            height={(2 * Math.hypot(w, h)) / z}
            fill="url(#ed-grid)"
          />
          <g opacity={graph ? 0.55 : 1}>
            {visible.areas.map((o) => (
              <Shape key={o.id} o={o} b={b} z={z} active={selectedIds.has(o.id)} />
            ))}
            {visible.path && (
              <g fill="none">
                <path d={visible.path} stroke="#60758c" strokeWidth={Math.max(0.14, 1.5 / z)} />
                <path
                  data-walls=""
                  d={visible.path}
                  stroke="transparent"
                  strokeWidth={Math.max(0.14, 8 / z)}
                />
              </g>
            )}
            {visible.items.map((o) => (
              <Shape key={o.id} o={o} b={b} z={z} active={selectedIds.has(o.id)} />
            ))}
          </g>
          {overlay && (
            <g
              opacity=".44"
              pointerEvents="none"
              stroke="#dd6a2a"
              strokeDasharray={4 / z}
              strokeWidth={2 / z}
              fill="none"
            >
              <path
                d={wallPath(
                  overlay.objects
                    .filter((o) => o.level === level && o.kind === 'wall')
                    .filter(inView(camera, (Math.hypot(w, h) + 60) / z, (Math.hypot(w, h) + 60) / z))
                )}
              />
              {overlay.objects
                .filter((o) => o.level === level && o.kind !== 'wall')
                .filter(inView(camera, (Math.hypot(w, h) + 60) / z, (Math.hypot(w, h) + 60) / z))
                .map((o) => (
                  <polygon
                    key={o.id}
                    points={outline(o)
                      .map((p) => p.x + ',' + p.y)
                      .join(' ')}
                  />
                ))}
            </g>
          )}
          {ids.length === 1 &&
            floor
              .find((o) => ids.includes(o.id))
              ?.polygon?.map((p, i) => (
                <circle
                  key={i}
                  data-item={ids[0]}
                  data-vertex={i}
                  cx={p.x}
                  cy={p.y}
                  r={5 / z}
                  stroke="#315bfd"
                  strokeWidth={2 / z}
                  fill="white"
                />
              ))}
          {graph && (
            <>
              {[...scene.edges, ...(path || [])].map((e, i) => {
                const a = nodes.get(e.from),
                  f = nodes.get(e.to)
                if (!a || !f || a.level !== level || f.level !== level) return null
                const active = i >= scene.edges.length
                const dx = f.x - a.x,
                  dy = f.y - a.y
                const amount = 2 / (z * (Math.hypot(dx, dy) || 1))
                return (
                  <line
                    key={i}
                    x1={a.x - dy * amount}
                    x2={f.x - dy * amount}
                    y1={a.y + dx * amount}
                    y2={f.y + dx * amount}
                    stroke={active ? '#2455fc' : closed(e, Date.now()) ? '#df481d' : '#4c918d'}
                    strokeWidth={(active ? 5 : 3) / z}
                  />
                )
              })}
              {scene.nodes.map(
                (n, i) =>
                  n.level === level &&
                  Math.abs(n.x - camera.x) * z < w / 2 + 12 &&
                  Math.abs(n.y - camera.y) * z < h / 2 + 12 && (
                    <g key={n.id} data-item={n.id} data-node="true">
                      <circle
                        cx={n.x}
                        cy={n.y}
                        r={10 / z}
                        stroke={ids.includes(n.id) ? '#315bfd' : '#326663'}
                        strokeWidth={(ids.includes(n.id) ? 4 : 1.5) / z}
                        fill={n.private ? '#bbc5d5' : 'white'}
                      />
                      <text x={n.x} y={n.y} fontSize={10 / z} fill="#36506b">
                        {i + 1}
                      </text>
                    </g>
                  )
              )}
            </>
          )}
          {box && (
            <rect
              x={box.left}
              y={box.top}
              width={box.w}
              height={box.h}
              stroke="#315bfd"
              strokeWidth={1 / z}
              fill="#315bfd22"
            />
          )}
          {drag?.guides?.x !== undefined && (
            <line
              x1={drag.guides.x}
              x2={drag.guides.x}
              y1={camera.y - h / z}
              y2={camera.y + h / z}
              stroke="#ed4b93"
              strokeWidth={1 / z}
            />
          )}
          {drag?.guides?.y !== undefined && (
            <line
              y1={drag.guides.y}
              y2={drag.guides.y}
              x1={camera.x - w / z}
              x2={camera.x + w / z}
              stroke="#ed4b93"
              strokeWidth={1 / z}
            />
          )}
        </g>
      </svg>
      <div className="ed-ruler">
        <div style={{ width: scale * z }} />
        {scale} м
      </div>
      <div className="ed-zoom">
        <button title="Уместить этаж" onClick={() => fit()}>
          <Scan />
        </button>
        <button title="Показать выделение" disabled={!ids.length || graph} onClick={() => fit(true)}>
          <Crosshair />
        </button>
        <button title="Уменьшить" onClick={() => set({ ...camera, z: clamp(z / 1.35) })}>
          <Minus />
        </button>
        <button title="Увеличить" onClick={() => set({ ...camera, z: clamp(z * 1.35) })}>
          <Plus />
        </button>
      </div>
    </div>
  )
}
