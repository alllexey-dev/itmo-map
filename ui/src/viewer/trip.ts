import type { Building, Edge, MapObject } from '../model'
import { floorText, purpose } from './catalog.ts'
import { steps } from './layout.ts'
import { closed, nearby, type Path, type Place } from './routes.ts'

export const climb = (path: Path) =>
  path.nodes.reduce((n, p, i) => n + (i ? Math.abs(p.level - path.nodes[i - 1].level) : 0), 0)
/** A calm walk with a wait at every floor. */
export const minutes = (meters: number, floors: number) =>
  Math.max(1, Math.ceil((meters / 1.25 + floors * 18) / 60))
/** A passage without a length would make the time a guess. */
export const isMeasured = (path: Path) => path.edges.every((e) => e.distance > 0)
export const duration = (path: Path) => (isMeasured(path) ? minutes(path.distance, climb(path)) + ' мин' : '')
export const metres = (n: number) =>
  n >= 1000 ? (n / 1000).toFixed(1).replace('.', ',') + ' км' : Math.ceil(n / 10) * 10 + ' м'

export function variantName(path: Path) {
  if (path.modes.includes('stepFree')) return 'Без ступеней'
  return path.edges.some((e) => e.kind === 'yard') ? 'Через двор' : 'По корпусу'
}

const ways: Record<string, string> = { stairs: 'По лестнице', lift: 'На лифте', ramp: 'По пандусу' }
/** What to do on every floor of a route. */
export function itinerary(path: Path) {
  const all = steps(path)
  return all.map((part, i) => {
    const next = all[i + 1]
    const text = next
      ? `${ways[part.leave ?? ''] ?? 'Перейдите'} ${next.level > part.level ? 'вверх' : 'вниз'} на ${floorText(next.level)}`
      : all.length > 1
        ? 'К точке Б'
        : 'Весь путь на этом этаже'
    return { ...part, text }
  })
}

type Near = { place: MapObject; distance: number; floors: number; start: string }
/** Reachable places by the length of the way, a floor counts as a walk. */
export function byWalk(building: Building, from: Place, places: MapObject[], now: number): Near[] {
  return nearby(building, from, places, now)
    .map((n) => ({ ...n, floors: Math.abs(n.place.level - from.level) }))
    .sort((a, b) => a.distance + a.floors * 25 - (b.distance + b.floors * 25))
}
/** The nearest useful places. The nearest toilet may be of no use to the person asking: the other one is there too. */
export function around(ranked: Near[]) {
  const toilets = ranked.filter((n) => purpose(n.place) === 'toilet')
  const sex = (o: MapObject) => o.props?.subclass?.match(/\.(male|female)$/)?.[1]
  const [first] = toilets
  const other = first && sex(first.place) ? toilets.find((n) => sex(n.place) !== sex(first.place)) : undefined
  return [
    first,
    other,
    ...['cooler', 'food', 'printer'].map((k) => ranked.find((n) => purpose(n.place) === k)),
  ].filter((n): n is Near => !!n && n.distance >= 1)
}

const date = (d: Date) => d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
/** "по 5 января" when it opens at midnight, "до 5 января, 14:30" otherwise. */
export function untilText(until: string) {
  const end = new Date(until)
  if (!Number.isFinite(end.getTime())) return ''
  if (end.getHours() + end.getMinutes() === 0) return 'по ' + date(new Date(end.getTime() - 1))
  return `до ${date(end)}, ${end.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`
}

export function closures(edges: Edge[], now: number) {
  return [
    ...new Set(
      edges
        .filter((e) => closed(e, now))
        .map((e) => [e.reason || 'Проход закрыт', untilText(e.until!)].filter(Boolean).join(' '))
    ),
  ]
}
