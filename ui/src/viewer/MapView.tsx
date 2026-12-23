import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type RefObject,
  type ReactNode,
} from 'react'
import { Maximize, Minus, Plus } from 'lucide-react'
import { ButtonGroup } from '@astryxdesign/core/ButtonGroup'
import { Button } from '@astryxdesign/core/Button'
import { Icon } from '@astryxdesign/core/Icon'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Text } from '@astryxdesign/core/Text'
import { HStack } from '@astryxdesign/core/Stack'
import './plan.css'
import type { Building, MapObject, Point } from '../model'
import { orient } from '../frame'
import { floor, floorText, inspectable, isObject, purpose, title, tone } from './catalog'
import { tint, Landmark } from './symbols'
import { RouteOverlay } from './RouteOverlay'
import {
  around,
  hold,
  bounds,
  cameraFor,
  clamp,
  corners,
  floorGeometry,
  labelsFor,
  legs,
  projects,
  type Camera,
  type Held,
  type PlanLabel,
  type Size,
  type Rect,
} from './layout'
import type { Path, Place } from './routes'
import { lift, wallSides } from './walls'

type Props = {
  building: Building
  level: number
  levels?: number[]
  selected?: Place
  path?: Path
  legIndex?: number
  changeLevel: (level: number) => void
  onPick: (place: Place) => void
  /** A tap picks the point under it, not the object. */
  picking?: boolean
  onDismiss?: () => void
  highlights?: Set<string>
  hover?: string
  onHover?: (place?: string) => void
  overview?: number
  children?: ReactNode
  /** Layout state of the floating panel: the camera keeps clear of it. */
  panel?: 'none' | 'open' | 'full'
  /** What each floor holds for the current category or route. */
  marks?: Map<number, number>
}
export function shape(o: MapObject) {
  return o.polygon?.length ? (
    <polygon points={o.polygon.map((p) => p.x + ',' + p.y).join(' ')} />
  ) : (
    <rect
      x={-(o.w || 0.5) / 2}
      y={-(o.h || 0.5) / 2}
      width={o.w || 0.5}
      height={o.h || 0.5}
      transform={`translate(${o.x} ${o.y}) rotate(${o.angle || 0})`}
    />
  )
}
export const Areas = memo(function Areas({ items }: { items: MapObject[] }) {
  return (
    <g className="v-rooms">
      {items.map((o) => {
        const k = purpose(o)
        const category = k === 'corridor' ? 'passage' : tone(k)
        return (
          <g
            key={o.id}
            data-id={o.id}
            data-use={category}
            data-study={o.props?.subclass === 'education' || undefined}
            className={inspectable(o) ? 'v-item' : ''}
          >
            {shape(o)}
          </g>
        )
      })}
    </g>
  )
})

export function Furnishings({
  items,
  scale,
  selected,
}: {
  items: MapObject[]
  scale: number
  selected?: string
}) {
  return (
    <>
      {items.map((o) => {
        const active = o.id === selected
        if (scale < 15 && !active && o.kind !== 'door') return null
        const { w = 0.6, h = 0.6 } = o,
          sign = o.props?.side === 'right' ? 1 : -1
        const desk = o.kind === 'desk',
          seat = o.kind === 'seat'

        return (
          <g
            key={o.id}
            data-id={o.id}
            className={'v-furniture ' + (active ? 'is-active' : '')}
            transform={`translate(${o.x} ${o.y}) rotate(${o.angle || 0})`}
          >
            {o.kind === 'door' ? (
              <>
                <rect x={-w / 2} y={-0.12} width={w} height={0.24} fill="var(--map-hall)" />
                {scale > 12 && (
                  <path
                    d={`M${-w / 2} 0v${-w}a${w} ${w} 0 0 1 ${w} ${w}`}
                    transform={o.props?.swing === 'right' ? 'scale(-1 1)' : undefined}
                    fill="none"
                    stroke="var(--map-edge)"
                    strokeWidth={0.025}
                  />
                )}
              </>
            ) : seat ? (
              <>
                <rect x={-w / 2} y={-h / 2} width={w} height={h} fill="transparent" />
                <g
                  transform={`translate(${sign * (w / 2 + 0.11)} 0) scale(${sign} 1)`}
                  fill="var(--chair)"
                  stroke="var(--chair-line)"
                  strokeWidth={0.02}
                >
                  <rect x={-0.12} y={-0.22} width={0.36} height={0.44} rx={0.1} />
                  <rect x={0.18} y={-0.21} width={0.095} height={0.42} rx={0.045} />
                </g>
              </>
            ) : (
              <rect
                className={desk ? 'v-desk' : 'v-chair'}
                x={-w / 2}
                y={-h / 2}
                width={w}
                height={h}
                rx={desk ? 0.075 : 0.16}
                strokeWidth={Math.max(0.018, 1 / scale)}
              />
            )}
          </g>
        )
      })}
    </>
  )
}

export function SeatNumbers({
  items,
  project,
  scale,
  selected,
}: {
  items: MapObject[]
  project: (p: Point) => Point
  scale: number
  selected?: string
}) {
  const r = clamp(scale * 0.317, 7.8, 17)
  return (
    <g>
      {items.map((o) => {
        // A seat without a number is not something to come to yet.
        if (o.kind !== 'seat' || !o.name || (scale < 15 && o.id !== selected)) return null
        const c = project(o),
          active = o.id === selected
        return (
          <g
            key={o.id}
            data-id={o.id}
            transform={`translate(${c.x} ${c.y})`}
            className={'v-dot' + (active ? ' selected' : '')}
          >
            <title>{'Место ' + o.name}</title>
            {active && <circle r={r + 2} fill="none" stroke="var(--seat-selected)" strokeWidth={2} />}
            <circle r={r} className="v-dot-bg" strokeWidth={1.4} />
            <text fontSize={clamp(r * 1.05, 9, 14)}>{o.name}</text>
          </g>
        )
      })}
    </g>
  )
}
export function Label({ b, l, hover }: { b: Building; l: PlanLabel; hover: boolean }) {
  const { o, icon, main, sub, size, emphasis, key } = l

  const r = emphasis ? 16 : size <= 11 ? 10 : 12
  const y = icon ? r + size * 0.7 + 4 : sub ? -9 : 0
  return (
    <g
      className={'v-label v-item' + (hover || emphasis ? ' is-emphasis' : '')}
      data-id={o.id}
      transform={`translate(${l.x} ${l.y})`}
    >
      {icon && (
        <g style={{ color: tint(b, key) }} className="v-poi">
          <circle r={r + 5} fill="transparent" />
          <rect
            x={-r}
            y={-r}
            width={r * 2}
            height={r * 2}
            rx={r * 0.55}
            fill="currentColor"
            stroke="var(--map-keyline)"
            strokeWidth={1.6}
          />
          <Landmark
            b={b}
            kind={key}
            x={-r * 0.6}
            y={-r * 0.6}
            width={r * 1.2}
            height={r * 1.2}
            strokeWidth={2.25}
            color="var(--map-marker)"
          />
        </g>
      )}
      {main && (
        <text className="v-place-text" y={y} fontSize={size}>
          {main}
        </text>
      )}
      {sub && (
        <text className="v-place-sub" y={y + 16} fontSize={12}>
          {sub}
        </text>
      )}
      <title>{title(b, o)}</title>
    </g>
  )
}

/** Solid walls that stand up when the plan is close, seen from right above as in MapLibre. */
function Walls({
  geo,
  camera,
  view,
  bearing,
  children,
}: {
  geo: ReturnType<typeof floorGeometry>
  camera: Camera
  view: WindowBox
  bearing: number
  /** Outlines that lie on top of the walls. */
  children: ReactNode
}) {
  const up = lift(camera.scale, view.canvas.height)
  const sides = up
    ? wallSides(geo.rings, camera, up, {
        left: view.x,
        right: view.canvas.width - view.x,
        top: view.y,
        bottom: view.canvas.height - view.y,
      })
    : []
  return (
    <g transform={`translate(${view.x} ${view.y})`} className="v-walls">
      {sides.map(({ shade, d }, i) => (
        <path key={i} className="v-wall-side" data-shade={shade} d={d} />
      ))}
      <g
        transform={`scale(${camera.scale * (1 + up)}) translate(${-camera.x} ${-camera.y}) rotate(${-bearing})`}
      >
        <WallTops d={geo.walls} scale={camera.scale} raised={up > 0} />
        {children}
      </g>
    </g>
  )
}
/** Thin walls keep a visible line on the overview. */
export const WallTops = memo(function WallTops({
  d,
  scale,
  raised,
}: {
  d: string
  scale: number
  raised?: boolean
}) {
  return (
    <path
      className="v-wall"
      data-raised={raised || undefined}
      d={d}
      strokeWidth={Math.max(0, 1.3 / scale - 0.1)}
    />
  )
})

function Pin({ x, y }: Point) {
  return (
    <path
      className="v-pin"
      transform={`translate(${x} ${y})`}
      d="M0 1C-3-5-13-11-13-22A13 13 0 1 1 13-22C13-11 3-5 0 1ZM0-27a5 5 0 1 0 .01 0Z"
    />
  )
}
const inside = (p: Point, ring: Point[]) =>
  ring.reduce((is, a, i) => {
    const b = ring[(i + 1) % ring.length]
    return a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x ? !is : is
  }, false)

type WindowBox = Size & Point & { canvas: Size; reserved: Rect[] }
// Fit the camera to the unobstructed area, but render geometry right to the
// edges. Keep text and landmarks out from under floating controls.
function useWindow(frame: RefObject<HTMLDivElement | null>, svg: RefObject<SVGSVGElement | null>) {
  const [view, set] = useState<WindowBox>({
    width: 800,
    height: 500,
    x: 400,
    y: 250,
    canvas: { width: 800, height: 500 },
    reserved: [],
  })
  useLayoutEffect(() => {
    const canvas = svg.current!,
      win = frame.current!
    const panels = Array.from(
      win.parentElement!.querySelectorAll<HTMLElement>(
        '.map-side,.v-scale,.v-floors,.v-zoom,.studio-bar,.map-search,.map-chips'
      )
    )
    const measure = () => {
      const rect = win.getBoundingClientRect(),
        bounds = canvas.getBoundingClientRect()
      const reserved = panels
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0)
        .map((r) => ({
          x: r.left - bounds.left + r.width / 2,
          y: r.top - bounds.top + r.height / 2,
          w: r.width,
          h: r.height,
        }))
      set({
        x: rect.left - bounds.left + rect.width / 2,
        y: rect.top - bounds.top + rect.height / 2,
        width: rect.width,
        height: rect.height,
        canvas: { width: bounds.width, height: bounds.height },
        reserved,
      })
    }
    const ob = new ResizeObserver(measure)
    for (const el of [win, canvas, ...panels]) ob.observe(el)
    measure()
    return () => ob.disconnect()
  }, [frame, svg])
  return view
}

/** Landmarks and seats are smaller than a fingertip. */
const REACH = 22

export default function MapView({
  building,
  level,
  levels = [],
  selected: chosen,
  path,
  legIndex,
  changeLevel,
  onPick,
  picking,
  onDismiss,
  highlights,
  hover,
  onHover,
  overview,
  children,
  panel = 'none',
  marks,
}: Props) {
  const frame = useRef<HTMLDivElement>(null)
  const selected = isObject(chosen) ? chosen : undefined
  const spot = chosen && !isObject(chosen) && chosen.level === level ? chosen : undefined

  const svg = useRef<SVGSVGElement>(null)
  const view = useWindow(frame, svg)
  const objects = useMemo(() => building.objects.filter((o) => o.level === level), [building, level])
  const byId = useMemo(() => new Map(objects.map((o) => [o.id, o])), [objects])
  const angle = building.bearing
  const geo = useMemo(() => floorGeometry(objects, angle), [objects, angle])
  const current = selected?.level === level ? selected : undefined
  const active = current
  const room = active?.room ? byId.get(active.room) : undefined
  const routeLegs = useMemo(() => (path ? legs(path) : []), [path])
  const i = legIndex ?? routeLegs.findIndex((l) => l.level === level)
  const leg = routeLegs[i]
  const context = room || active
  const focusBox = useMemo(() => {
    if (leg) {
      const ps: Point[] = [...leg.nodes]
      if (current && i === routeLegs.length - 1) ps.push(...(room ? corners(room) : [current]))
      return cameraFor(bounds(ps.map((p) => orient(p, -angle))), view, 'route')
    }
    if (context && geo.footprints.has(context.id)) {
      const box = geo.footprints.get(context.id)!
      if (context.kind === 'room' && geo.furniture.some((o) => o.kind === 'seat' && o.room === context.id)) {
        if (view.width < 520) {
          // In a seat picker use the bounds of the desks, not the empty far corner.
          const desks = geo.furniture.filter((o) => o.kind === 'desk' && o.room === context.id)
          if (desks.length) {
            const inset = bounds(desks.flatMap(corners).map((p) => orient(p, -angle)))
            return {
              ...inset,
              scale: clamp(
                Math.min((view.width - 32) / (inset.w + 0.9), (view.height - 22) / (inset.h + 0.36)),
                12,
                85
              ),
            }
          }
        }
        const fitted = cameraFor(box, view, 'room')
        // At room scale do not waste a third of a phone screen on white margins.
        return {
          ...fitted,
          scale: Math.max(
            fitted.scale,
            Math.min(
              96,
              (view.width - 18) / Math.max(4, box.w + 0.25),
              (view.height - 20) / Math.max(4, box.h + 0.25)
            )
          ),
        }
      }
      // Keep the neighbours and the corridor in view: a room alone says nothing about where it is.
      if (context.kind === 'room')
        return cameraFor(around(box, geo.extent, view.width < 520 ? 24 : 44, 30), view, 'room')
      return cameraFor(box, view, 'point')
    }
    if (spot) return cameraFor({ ...orient(spot, -angle), w: 0, h: 0 }, view, 'point')
    if (current) return cameraFor({ ...orient(current, -angle), w: 0, h: 0 }, view, 'point')
    return cameraFor(geo.extent, view, 'overview')
  }, [context, current, room, i, geo, leg, view, angle, routeLegs, spot])
  const focusKey = [building.id, overview].join(':')
  const [manual, setCamera] = useState<Held & { key: string }>()
  const camera = manual?.key === focusKey ? hold(manual, view) : focusBox
  const { x, y, scale } = camera
  const cameraRef = useRef(camera)
  const touch = useRef(new Map<number, Point>())
  const start = useRef<(Point & { id?: string }) | null>(null)
  const currentNav = useRef({ view, geo, focusKey })
  // Another floor, a place selected or closed: the plan stays where it is; the viewer asks to go there by `overview`.
  const about = [level, i, context?.id ?? (spot && spot.x + ',' + spot.y)].join(':')
  const last = useRef({ focusKey, about, value: camera, at: view })
  useLayoutEffect(() => {
    const was = last.current
    if (was.focusKey === focusKey && was.about !== about && manual?.key !== focusKey) {
      last.current = { ...was, about }
      setCamera({ key: focusKey, value: was.value, at: was.at })
      return
    }
    last.current = { focusKey, about, value: camera, at: view }
    cameraRef.current = camera
    currentNav.current = { view, geo, focusKey }
  })
  function navigate(dx: number, dy: number, factor = 1, cx = 0, cy = 0) {
    const c = cameraRef.current
    const { view, geo, focusKey } = currentNav.current
    const min = cameraFor(geo.extent, view, 'overview').scale
    const s = clamp(c.scale * factor, Math.min(min * 0.82, c.scale), 200)
    const box = geo.extent
    const newX = c.x + cx / c.scale - (cx + dx) / s,
      newY = c.y + cy / c.scale - (cy + dy) / s
    // A camera kept from a larger floor may look past this one: it comes back at its own pace.
    const next = {
      x: clamp(newX, Math.min(c.x, box.x - box.w / 2), Math.max(c.x, box.x + box.w / 2)),
      y: clamp(newY, Math.min(c.y, box.y - box.h / 2), Math.max(c.y, box.y + box.h / 2)),
      scale: s,
    }
    cameraRef.current = next
    setCamera({ key: focusKey, value: next, at: view })
  }
  const point = (clientX: number, clientY: number) => {
    const rect = svg.current!.getBoundingClientRect(),
      v = currentNav.current.view
    return { x: clientX - rect.x - v.x, y: clientY - rect.y - v.y }
  }
  useEffect(() => {
    const el = svg.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const p = point(e.clientX, e.clientY)
      navigate(0, 0, Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.06 : 0.0027)), p.x, p.y)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])
  const gesture = () => {
    const [a, b = a] = touch.current.values()
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }
  }
  function down(e: PointerEvent<SVGSVGElement>) {
    if (e.button !== 0) return
    const p = point(e.clientX, e.clientY)
    touch.current.set(e.pointerId, p)
    start.current =
      touch.current.size === 1
        ? {
            ...p,
            id: (e.target as Element).closest('[data-id]')?.getAttribute('data-id') ?? undefined,
          }
        : null
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    if (!touch.current.has(e.pointerId)) return
    const old = gesture(),
      p = point(e.clientX, e.clientY)
    if (start.current && Math.hypot(p.x - start.current.x, p.y - start.current.y) < 5) return
    touch.current.set(e.pointerId, p)
    start.current = null
    const after = gesture()
    navigate(after.x - old.x, after.y - old.y, after.d / old.d, old.x, old.y)
  }
  function release(e: PointerEvent<SVGSVGElement>) {
    touch.current.delete(e.pointerId)
    start.current = null
  }
  function up(e: PointerEvent<SVGSVGElement>) {
    const p = start.current
    release(e)
    if (p && !path) pick(p, p.id)
  }
  /** What is at a point of the screen, in pixels from the point the camera looks at. */
  function pick(p: Point, id?: string) {
    const plan = orient({ x: x + p.x / scale, y: y + p.y / scale }, angle)
    if (picking) return onPick({ level, ...plan })
    let obj = id ? byId.get(id) : undefined
    if (scale >= 15 && obj?.kind !== 'seat') {
      let nearest = REACH
      for (const seat of geo.furniture) {
        if (seat.kind !== 'seat') continue
        const pt = project(seat),
          d = Math.hypot(pt.x - view.x - p.x, pt.y - view.y - p.y)
        if (d < nearest) {
          nearest = d
          obj = seat
        }
      }
    }
    const place = obj && (inspectable(obj) ? obj : obj.room ? byId.get(obj.room) : undefined)
    if (place) onPick(place)
    else onDismiss?.()
  }
  /** The object in the middle of the window, for the keyboard. */
  function middle() {
    const near = labels.find((l) => Math.hypot(l.x - view.x, l.y - view.y) < REACH)
    if (near) return near.o.id
    const at = orient({ x, y }, angle)
    return objects.findLast((o) => inspectable(o) && inside(at, corners(o)))?.id
  }
  const project = (p: Point) => projects(camera, orient(p, -angle), view)
  const points = leg?.nodes.map(project) ?? []
  const seats = geo.furniture
  const showSeats = scale >= 15 && seats.some((o) => o.kind === 'seat' && o.room === context?.id)
  const labels = labelsFor(
    geo,
    camera,
    view.canvas,
    view,
    active?.id,
    highlights,
    points,
    view.reserved
  ).filter((l) => !showSeats || l.o.id !== context?.id)
  const step =
    [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].filter((n) => n * scale <= 76).at(-1) ?? 0.1
  const marked = geo.areas.flatMap((o) => {
    const chosen = o.id === active?.id || o.id === room?.id
    if (!chosen && o.id !== hover && !highlights?.has(o.id)) return []
    return [{ o, look: chosen ? ' is-highlight' : o.id === hover ? ' is-hover' : '' }]
  })
  const tooShort = view.canvas.height < 330
  return (
    <section
      className={
        'plan-surface plan-focus panel-' + panel + (path ? ' with-path' : '') + (picking ? ' is-picking' : '')
      }
      aria-label="Карта кампуса"
    >
      <HStack className="map-frame" ref={frame} />
      <svg
        ref={svg}
        className="v-map"
        role="img"
        aria-label={'План · ' + floor(level) + ' этаж'}
        tabIndex={0}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={release}
        onLostPointerCapture={release}
        onPointerOver={(e) => {
          if (e.pointerType === 'mouse' && !start.current) {
            const o = byId.get((e.target as Element).closest('[data-id]')?.getAttribute('data-id') || '')
            onHover?.(o && inspectable(o) ? o.id : undefined)
          }
        }}
        onPointerLeave={() => onHover?.(undefined)}
        onKeyDown={(e) => {
          switch (e.key) {
            case '+':
            case '=':
              navigate(0, 0, 1.4)
              break
            case '-':
              navigate(0, 0, 1 / 1.4)
              break
            case 'ArrowLeft':
              navigate(65, 0)
              break
            case 'ArrowRight':
              navigate(-65, 0)
              break
            case 'ArrowUp':
              navigate(0, 65)
              break
            case 'ArrowDown':
              navigate(0, -65)
              break
            case 'Home':
              setCamera(undefined)
              break
            case 'Enter':
              if (!path) pick({ x: 0, y: 0 }, middle())
              break
            default:
              return
          }
          e.preventDefault()
        }}
      >
        <g
          transform={`translate(${view.x} ${view.y}) scale(${scale}) translate(${-x} ${-y}) rotate(${-angle})`}
        >
          <Areas items={geo.areas} />
          {marked.map(({ o, look }) => (
            <g key={o.id} className={'v-match' + look}>
              {shape(o)}
            </g>
          ))}
          <Furnishings items={seats} scale={scale} selected={active?.id} />
        </g>
        <Walls geo={geo} camera={camera} view={view} bearing={angle}>
          {marked.map(({ o, look }) => (
            <g key={o.id} className={'v-rim' + look} strokeWidth={2.75 / scale}>
              {shape(o)}
            </g>
          ))}
        </Walls>
        {labels.map((l) => (
          <Label key={l.o.id} b={building} l={l} hover={hover === l.o.id} />
        ))}
        {path && leg && <RouteOverlay path={path} index={i} points={points} />}
        {spot && !path && <Pin {...project(spot)} />}
        {!leg && <SeatNumbers items={seats} project={project} scale={scale} selected={active?.id} />}
      </svg>
      <>
        {levels.length > 1 && (
          <nav aria-label="Этажи" className="v-floors">
            <ButtonGroup
              label="Этаж"
              orientation={tooShort ? 'horizontal' : 'vertical'}
              size="lg"
              elevation="low"
            >
              {levels.map((l) => (
                <Button
                  label={floorText(l) + (marks?.get(l) ? ', найдено: ' + marks.get(l) : '')}
                  key={l}
                  width={40}
                  aria-pressed={l === level}
                  variant={l === level ? 'primary' : 'secondary'}
                  onClick={() => changeLevel(l)}
                >
                  {floor(l)}
                </Button>
              ))}
            </ButtonGroup>
            {!tooShort &&
              levels.map((l, i) =>
                marks?.get(l) ? (
                  <span
                    key={l}
                    className="v-floor-mark"
                    style={{ top: `${(i * 100) / levels.length}%` }}
                    aria-hidden="true"
                  >
                    {marks.get(l)}
                  </span>
                ) : null
              )}
          </nav>
        )}
        <HStack className="v-scale" gap={2} vAlign="center">
          <svg width={step * scale + 2} height="8" aria-hidden="true">
            <path d={'M1 2v5h' + step * scale + 'v-5'} fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
          <Text type="supporting">{step} м</Text>
          <Text type="supporting">Неофициальный план</Text>
        </HStack>
        <nav className="v-zoom" aria-label="Масштаб">
          <ButtonGroup
            label="Масштаб"
            orientation={tooShort ? 'horizontal' : 'vertical'}
            size={tooShort ? 'md' : 'lg'}
            elevation="low"
          >
            <IconButton label="Приблизить" icon={<Icon icon={Plus} />} onClick={() => navigate(0, 0, 1.35)} />
            <IconButton
              label="Отдалить"
              icon={<Icon icon={Minus} />}
              onClick={() => navigate(0, 0, 1 / 1.35)}
            />
            <IconButton
              label="По центру"
              icon={<Icon icon={Maximize} />}
              onClick={() => setCamera(undefined)}
            />
          </ButtonGroup>
        </nav>
      </>
      {children}
    </section>
  )
}
