import { orient } from '../frame'
import { memo, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import {
  Armchair,
  BookOpen,
  Coffee,
  Cross,
  DoorOpen,
  Droplet,
  Info,
  LogIn,
  Maximize,
  Minus,
  Moon,
  Plus,
  Plug,
  Printer,
  Star,
  Sun,
  Wifi,
  ArrowUpDown,
  Footprints,
  MapPin,
  type LucideIcon,
} from 'lucide-react'
import type { Building, MapObject, Point } from '../model'
import type { Path, Place } from './routes'
import { floor, inspectable, title } from './catalog'

const icons = new Map<string, LucideIcon>(
  Object.entries({
    plug: Plug,
    socket: Plug,
    seat: Armchair,
    coffee: Coffee,
    book: BookOpen,
    droplet: Droplet,
    cooler: Droplet,
    wifi: Wifi,
    printer: Printer,
    cross: Cross,
    aid: Cross,
    door: DoorOpen,
    room: DoorOpen,
    star: Star,
    info: Info,
    lift: ArrowUpDown,
    stairs: Footprints,
    entrance: LogIn,
  })
)

export function symbol(building: Building, kind: string) {
  return icons.get(building.types?.[kind]?.icon) ?? icons.get(kind) ?? MapPin
}

type Camera = Point & { scale: number }
type Props = {
  building: Building
  level: number
  levels: number[]
  changeLevel: (level: number) => void
  selected?: Place
  path?: Path
  onPick: (place: Place) => void
  picking: boolean
  dark: boolean
  toggle: () => void
}

function bounds(points: Point[]) {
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

function corners(o: MapObject) {
  if (o.polygon?.length) return o.polygon
  const w = (o.w || 1) / 2,
    h = (o.h || 1) / 2
  return [
    { x: o.x - w, y: o.y - h },
    { x: o.x + w, y: o.y + h },
  ]
}

function priority(o: MapObject) {
  return ['corridor', 'room', 'wall', 'door', 'desk', 'chair', 'seat'].indexOf(o.kind) + 1 || 8
}

const Glyph = memo(function Glyph({
  building,
  o,
  scale,
  active,
  focus,
}: {
  building: Building
  o: MapObject
  scale: number
  active: boolean
  focus: boolean
}) {
  const { kind, w = 0.65, h = 0.65, angle = 0 } = o
  const pos = 'translate(' + o.x + ' ' + o.y + ')'
  const transform = pos + ' rotate(' + angle + ')'
  const attrs = { 'data-id': o.id, className: 'v-' + (active ? 'active' : 'item') }
  const points = o.polygon?.map((p) => p.x + ',' + p.y).join(' ')
  if (kind === 'room' || kind === 'corridor') {
    const box = bounds(corners(o))
    const font = Math.min(19, (box.w * scale) / ((o.name?.length || 1) * 0.68 + 1), box.h * scale * 0.36)
    const name = o.props?.title
    const detail = name && box.w * scale > name.length * 7 + 18 && box.h * scale > 62
    return (
      <g {...attrs}>
        <g
          fill={active || focus ? 'var(--v-tint)' : kind === 'room' ? 'var(--v-paper)' : 'var(--v-hall)'}
          stroke={active ? 'var(--v-blue)' : 'var(--v-line)'}
          strokeWidth={Math.max(0.04, (active ? 2 : 1) / scale)}
        >
          {points ? (
            <polygon points={points} />
          ) : (
            <rect transform={transform} x={-w / 2} y={-h / 2} width={w} height={h} />
          )}
        </g>
        {kind === 'room' && font >= 10 && (!focus || scale < 100) && (
          <g
            transform={
              'translate(' +
              box.x +
              ' ' +
              box.y +
              ') rotate(' +
              building.bearing +
              ') scale(' +
              1 / scale +
              ')'
            }
          >
            <text y={detail ? -9 : 0} fontSize={font} fontWeight={700} fill="var(--v-ink)">
              {o.name}
            </text>
            {detail && (
              <text y={11} fontSize={13} fill="var(--v-muted)">
                {name}
              </text>
            )}
          </g>
        )}
      </g>
    )
  }
  if (kind === 'wall' && points)
    return (
      <polyline
        points={points}
        fill="none"
        stroke="var(--v-wall)"
        strokeWidth={Math.max(0.105, 2 / scale)}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    )
  if (kind === 'door')
    return (
      <g transform={transform} {...attrs}>
        <rect x={-w / 2} y={-0.12} width={w} height={0.24} fill="var(--v-hall)" />
        <path
          d={'M' + -w / 2 + ' 0v' + -w + 'a' + w + ' ' + w + ' 0 0 1 ' + w + ' ' + w}
          fill="none"
          stroke="var(--v-wall)"
          strokeWidth={0.038}
        />
      </g>
    )
  if (kind === 'desk' || kind === 'chair' || kind === 'seat') {
    if (scale < 18 && !active) return null
    const seat = kind === 'seat'
    const desk = kind === 'desk'
    if (!seat)
      return (
        <rect
          {...attrs}
          transform={transform}
          x={-w / 2}
          y={-h / 2}
          width={w}
          height={h}
          rx={desk ? 0.1 : 0.2}
          stroke="var(--v-furniture-line)"
          strokeWidth={0.024}
          fill={desk ? 'var(--v-desk)' : 'var(--v-chair)'}
        />
      )
    const right = o.props?.side === 'right'
    const size = Math.min(w, h)
    const font = Math.min(16, size * scale * 0.65, (size * scale) / (Math.max(1, o.name?.length || 0) * 0.7))
    return (
      <g {...attrs}>
        <g transform={transform}>
          <rect x={-w / 2} y={-h / 2} width={w} height={h} fill="transparent" />
          <rect
            x={right ? w * 0.29 : -w * 0.56}
            y={-size * 0.35}
            width={w * 0.27}
            height={size * 0.7}
            rx={0.1}
            fill="var(--v-back)"
          />
          <ellipse
            rx={w * 0.45}
            ry={Math.min(h * 0.45, w * 0.5)}
            stroke="var(--v-paper)"
            strokeWidth={1 / scale}
            fill={active ? 'var(--v-blue)' : 'var(--v-seat)'}
          />
          {active && (
            <ellipse
              rx={w * 0.45 + 2 / scale}
              ry={Math.min(h * 0.45, w * 0.5) + 2 / scale}
              stroke="var(--v-blue)"
              fill="none"
              strokeWidth={2 / scale}
            />
          )}
        </g>
        {font >= 9 && (
          <text
            transform={pos + ' rotate(' + building.bearing + ')'}
            fontWeight={700}
            fontSize={font / scale}
            fill={active ? 'var(--v-paper)' : 'var(--v-ink)'}
          >
            {o.name}
          </text>
        )}
      </g>
    )
  }
  if (!active && scale < 16 && !['entrance', 'lift', 'stairs'].includes(kind)) return null
  const Icon = symbol(building, kind)
  const color = building.types?.[kind]?.color
  const tint = color && /^#[0-9a-f]{6}$/i.test(color) ? color : 'var(--v-blue)'
  return (
    <g transform={pos + ' rotate(' + building.bearing + ') scale(' + 1 / scale + ')'} {...attrs}>
      <circle r={13} fill="var(--v-paper)" stroke={tint} strokeWidth={1.5} />
      <Icon x={-8} y={-8} width={16} height={16} color={tint} />
      <title>{title(building, o)}</title>
    </g>
  )
})

function RouteLine({ path, level, scale }: { path: Path; level: number; scale: number }) {
  const line = path.nodes
    .map((n, i) =>
      n.level !== level ? '' : (path.nodes[i - 1]?.level === level ? 'L' : 'M') + n.x + ',' + n.y
    )
    .join(' ')
  return (
    <g pointerEvents="none" strokeLinejoin="round" strokeLinecap="round" fill="none">
      <path d={line} stroke="var(--v-paper)" strokeWidth={9 / scale} />
      <path d={line} stroke="var(--v-blue)" strokeWidth={5 / scale} />
      {path.nodes.map(
        (n, i) =>
          n.level === level &&
          (path.nodes[i - 1]?.level !== level || path.nodes[i + 1]?.level !== level) && (
            <circle
              key={i}
              cx={n.x}
              cy={n.y}
              r={6 / scale}
              fill="var(--v-paper)"
              stroke="var(--v-blue)"
              strokeWidth={4 / scale}
            />
          )
      )}
    </g>
  )
}

export default function MapView({
  building,
  level,
  levels,
  selected,
  path,
  changeLevel,
  onPick,
  picking,
  dark,
  toggle,
}: Props) {
  const svg = useRef<SVGSVGElement>(null)
  const [{ width, height }, resize] = useState({ width: 800, height: 500 })
  const objects = useMemo(
    () => building.objects.filter((o) => o.level === level).sort((a, b) => priority(a) - priority(b)),
    [building, level]
  )
  const local: Place | undefined = selected && selected.level === level ? selected : undefined
  const selectedId = local && 'id' in local ? local.id : undefined
  const picked = objects.find((o) => o.id === selectedId)
  const roomId = picked?.room ?? selectedId
  const room = objects.find((o) => o.kind === 'room' && o.id === roomId)
  const [manual, move] = useState<Camera>()
  const fit = useMemo(() => {
    const route = path?.nodes.filter((n) => n.level === level)
    const points = route?.length
      ? [...route, ...(local ? [local] : [])]
      : room
        ? corners(room)
        : local
          ? [local]
          : objects.flatMap(corners)
    const box = bounds(points.map((p) => orient(p, -building.bearing)))
    const scale = Math.max(
      0.02,
      Math.min(
        140,
        (width - (width < 560 ? 84 : 130)) / Math.max(4, box.w + 1),
        (height - 82) / Math.max(4, box.h + 1)
      )
    )
    return { x: box.x + 18 / scale, y: box.y, scale }
  }, [width, height, objects, local, room, path, level])
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => resize(entry.contentRect))
    observer.observe(svg.current!)
    return () => observer.disconnect()
  }, [])
  // Keep the user's pan/zoom when a time check reproduces the same route.
  const pathKey = path && JSON.stringify(path.nodes.map((n) => n.id))
  const previous = useRef<{ room?: string; pathKey?: string }>({})
  useLayoutEffect(() => {
    // Switching between visible seats on a zoomed plan should not zoom back out.
    const before = previous.current
    previous.current = { room: room?.id, pathKey }
    if (
      room &&
      picked?.kind === 'seat' &&
      before.room === room.id &&
      !before.pathKey &&
      !pathKey &&
      manual &&
      Math.abs(orient(picked, -building.bearing).x - manual.x) * manual.scale < width / 2 - 60 &&
      Math.abs(orient(picked, -building.bearing).y - manual.y) * manual.scale < height / 2 - 48
    )
      return
    move(undefined)
  }, [level, selected, pathKey])
  const camera = manual ?? fit
  const { x, y, scale } = camera
  const current = useRef(camera)
  useLayoutEffect(() => {
    current.current = camera
  })
  function navigate(dx: number, dy: number, factor = 1, cx = 0, cy = 0) {
    const c = current.current
    const s = Math.min(400, Math.max(0.02, c.scale * factor))
    const next = {
      x: c.x + cx / c.scale - (cx + dx) / s,
      y: c.y + cy / c.scale - (cy + dy) / s,
      scale: s,
    }
    current.current = next
    move(next)
  }
  useLayoutEffect(() => {
    const el = svg.current!
    function wheel(event: WheelEvent) {
      event.preventDefault()
      const rect = el.getBoundingClientRect()
      navigate(
        0,
        0,
        Math.exp(-event.deltaY * 0.0025),
        event.clientX - rect.x - rect.width / 2,
        event.clientY - rect.y - rect.height / 2
      )
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])

  const pointers = useRef(new Map<number, Point>()).current
  const tap = useRef<(Point & { id?: string }) | undefined>(undefined)
  function point(event: PointerEvent) {
    const rect = svg.current!.getBoundingClientRect()
    return { x: event.clientX - rect.x - width / 2, y: event.clientY - rect.y - height / 2 }
  }
  function gesture() {
    const [a, b = a] = pointers.values()
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }
  }
  const step =
    [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].filter((n) => n * scale <= 90).at(-1) ?? 0.1
  return (
    <section className="v-map" aria-label="Интерактивный план">
      <svg
        ref={svg}
        className={'v-stage' + (picking ? ' v-picking' : '')}
        role="img"
        tabIndex={0}
        aria-label={
          'Этаж ' +
          floor(level) +
          '. Стрелки для перемещения, плюс и минус для масштаба. Объекты доступны в списке.'
        }
        style={{ cursor: picking ? 'crosshair' : undefined }}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          const p = point(e)
          pointers.set(e.pointerId, p)
          tap.current =
            pointers.size === 1
              ? { ...p, id: (e.target as Element).closest('[data-id]')?.getAttribute('data-id') ?? undefined }
              : undefined
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (!pointers.has(e.pointerId)) return
          const before = gesture()
          const p = point(e)
          pointers.set(e.pointerId, p)
          if (tap.current && Math.hypot(p.x - tap.current.x, p.y - tap.current.y) <= 5) return
          tap.current = undefined
          const after = gesture()
          navigate(after.x - before.x, after.y - before.y, after.d / before.d, before.x, before.y)
        }}
        onPointerCancel={(e) => {
          pointers.delete(e.pointerId)
          tap.current = undefined
        }}
        onLostPointerCapture={(e) => {
          pointers.delete(e.pointerId)
          tap.current = undefined
        }}
        onPointerUp={(e) => {
          pointers.delete(e.pointerId)
          if (!tap.current) return
          const p = tap.current
          tap.current = undefined
          const obj = objects.find((o) => o.id === p.id)
          if (picking || !obj)
            onPick({ level, ...orient({ x: x + p.x / scale, y: y + p.y / scale }, building.bearing) })
          else if (inspectable(obj)) onPick(obj)
          else if (obj.room) {
            const parent = objects.find((o) => o.id === obj.room)
            if (parent) onPick(parent)
          }
        }}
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
              move(undefined)
              break
            case 'Enter':
              onPick({ level, ...orient({ x, y }, building.bearing) })
              break
            default:
              return
          }
          e.preventDefault()
        }}
      >
        <g
          transform={
            'translate(' +
            width / 2 +
            ' ' +
            height / 2 +
            ') scale(' +
            scale +
            ') translate(' +
            -x +
            ' ' +
            -y +
            ') rotate(' +
            -building.bearing +
            ')'
          }
        >
          {objects.map((o) => (
            <Glyph
              key={o.id}
              building={building}
              o={o}
              scale={scale}
              active={o.id === selectedId}
              focus={!!room && room.id === o.id}
            />
          ))}
          {path && <RouteLine path={path} scale={scale} level={level} />}
          {local && (!picked || (picked.kind !== 'room' && (picked.kind !== 'seat' || scale < 18))) && (
            <g
              transform={
                'translate(' +
                local.x +
                ' ' +
                local.y +
                ') rotate(' +
                building.bearing +
                ') scale(' +
                1 / scale +
                ')'
              }
              pointerEvents="none"
            >
              <MapPin x={-16} y={-38} width={32} height={32} fill="var(--v-blue)" color="white" />
            </g>
          )}
        </g>
      </svg>
      {picking && <div className="v-target" aria-hidden="true" />}
      <div className="v-controls">
        <button onClick={toggle} aria-label={dark ? 'Светлая тема' : 'Тёмная тема'}>
          {dark ? <Sun /> : <Moon />}
        </button>
        <div className="v-floors" aria-label="Этажи" role="group">
          {levels.map((l) => (
            <button
              key={l}
              aria-label={'Этаж ' + floor(l)}
              aria-pressed={l === level}
              onClick={() => changeLevel(l)}
            >
              {floor(l)}
            </button>
          ))}
        </div>
        <div className="v-zoom">
          <button aria-label="Приблизить" onClick={() => navigate(0, 0, 1.5)}>
            <Plus />
          </button>
          <button aria-label="Отдалить" onClick={() => navigate(0, 0, 1 / 1.5)}>
            <Minus />
          </button>
          <button aria-label="По центру" onClick={() => move(undefined)}>
            <Maximize />
          </button>
        </div>
      </div>
      <div className="v-scale">
        <span style={{ width: step * scale }} />
        {step} м
      </div>
    </section>
  )
}
