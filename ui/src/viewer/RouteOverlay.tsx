import { ArrowDown, ArrowUp } from 'lucide-react'
import type { Point } from '../model'
import type { Path } from './routes'
import { floor } from './catalog'
import { legs, exitFloor } from './layout'

function Stroke({ points }: { points: Point[] }) {
  const line = points.map(({ x, y }, i) => (i ? 'L' : 'M') + x + ',' + y).join(' ')
  let length = 0,
    next = 52
  const arrows = []
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      z = points[i],
      dx = z.x - a.x,
      dy = z.y - a.y,
      d = Math.hypot(dx, dy)
    while (next < length + d) {
      const t = (next - length) / d
      arrows.push(
        <path
          key={next}
          d="M-1.6 -1.5L.5 0L-1.6 1.5"
          stroke="#fff"
          strokeWidth="1.5"
          transform={`translate(${a.x + t * dx} ${a.y + t * dy}) rotate(${(Math.atan2(dy, dx) * 180) / Math.PI})`}
        />
      )
      next += 68
    }
    length += d
  }
  return (
    <g fill="none" strokeLinejoin="round" strokeLinecap="round">
      <path d={line} stroke="var(--map-keyline)" strokeWidth={9} />
      <path d={line} stroke="var(--route)" strokeWidth={5.5} />
      {arrows}
    </g>
  )
}
export function RouteOverlay({
  path,
  index,
  points,
  showLandings = false,
}: {
  path: Path
  index: number
  points: Point[]
  showLandings?: boolean
}) {
  const part = legs(path)[index]
  if (!part || !points.length) return null
  const a = points[0],
    z = points.at(-1)!
  const exit = showLandings ? part.next : exitFloor(path, index)
  const up = (exit ?? part.level) > part.level
  const Icon = up ? ArrowUp : ArrowDown
  const tiny = Math.hypot(a.x - z.x, a.y - z.y) < 38
  return (
    <g pointerEvents="none" textAnchor="middle" dominantBaseline="central">
      <Stroke points={points} />
      {!tiny && (
        <g transform={`translate(${a.x} ${a.y})`}>
          <circle r="13" fill="var(--map-keyline)" stroke="var(--route)" strokeWidth="3" />
          <text fontSize="13" fontWeight="700" fill="var(--route)">
            {index === 0 ? 'А' : floor(part.level)}
          </text>
        </g>
      )}
      <g transform={`translate(${z.x} ${z.y})`}>
        {exit !== undefined ? (
          <>
            <rect
              x="-25"
              y="-15"
              width="50"
              height="30"
              rx="15"
              fill="var(--route)"
              stroke="var(--map-keyline)"
              strokeWidth="2"
            />
            <Icon x={-18} y={-9} width={18} height={18} color="var(--map-keyline)" strokeWidth={2.5} />
            <text x="9" fontSize="14" fontWeight="700" fill="var(--map-keyline)">
              {floor(exit)}
            </text>
          </>
        ) : (
          <>
            <path
              d="M0 1 C-3 -5 -16 -12 -16 -24 A16 16 0 1 1 16 -24 C16 -12 3 -5 0 1Z"
              stroke="var(--map-keyline)"
              fill="var(--route)"
              strokeWidth="2.5"
            />
            <text y="-23" fontWeight="700" fontSize="15" fill="var(--map-keyline)">
              Б
            </text>
          </>
        )}
      </g>
    </g>
  )
}
