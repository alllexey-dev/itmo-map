import type { Building, Kind, MapObject, Point } from '../model'
import type { Place } from './routes'

const labels = new Map(
  Object.entries({
    room: 'Аудитория',
    corridor: 'Коридор',
    door: 'Дверь',
    entrance: 'Вход',
    seat: 'Место',
    socket: 'Розетка',
    cooler: 'Кулер',
    stairs: 'Лестница',
    lift: 'Лифт',
    toilet: 'Туалет',
    desk: 'Стол',
    chair: 'Стул',
    wall: 'Стена',
    aid: 'Аптечка',
  })
)

export const floor = (level: number) => (level >= 0 ? level + 1 : level)
export const typeName = (building: Building, kind: string) =>
  building.types?.[kind]?.name || labels.get(kind) || kind || 'Объект'
export function title(building: Building, place: Place) {
  if (!('id' in place)) return 'Точка на плане'
  const type = typeName(building, place.kind)
  if (place.kind === 'seat') return place.name ? 'Место ' + place.name : type
  return [place.name, place.props?.title].filter(Boolean).join(' · ') || type
}

const finite = (point: Point) => point && Number.isFinite(point.x) && Number.isFinite(point.y)
export function visible(o: MapObject, now: number) {
  const { visibleFrom, visibleUntil } = o?.props ?? {}
  return (
    finite(o) &&
    typeof o.id === 'string' &&
    !!o.id &&
    Number.isInteger(o.level) &&
    typeof o.kind === 'string' &&
    typeof o.name === 'string' &&
    Number.isFinite(o.angle ?? 0) &&
    [o.w, o.h].every((n) => n === undefined || (Number.isFinite(n) && n >= 0)) &&
    (!o.props || Object.values(o.props).every((value) => typeof value === 'string')) &&
    (!o.polygon || (Array.isArray(o.polygon) && o.polygon.every(finite))) &&
    (!visibleFrom || Date.parse(visibleFrom) <= now) &&
    (!visibleUntil || Date.parse(visibleUntil) > now)
  )
}

export function inspectable(o: MapObject) {
  return !['wall', 'corridor', 'chair', 'desk', 'door'].includes(o.kind) || !!o.name || !!o.props?.title
}

export function fields(kind?: Kind) {
  return (Array.isArray(kind?.fields) ? kind.fields : [])
    .filter((field) => typeof field === 'string')
    .map((field) => {
      const [key, type = 'string'] = field.split(':')
      return { key, type }
    })
}

export function format(value: string) {
  return value === 'true' ? 'Да' : value === 'false' ? 'Нет' : value
}

const byName = new Intl.Collator('ru', { numeric: true })
const normalize = (s: string) => s.toLowerCase().replaceAll('ё', 'е')
export function search(building: Building, text: string, kind = '', filters: Record<string, string> = {}) {
  const query = text.trim()
  const words = normalize(query).split(/\s+/)
  const criteria = Object.entries(filters)
  const rooms = new Map(building.objects.filter((o) => o.kind === 'room').map((o) => [o.id, o]))
  const bookable = new Set(building.objects.filter((o) => o.booking?.confirmed).map((o) => o.room))
  return building.objects
    .filter((o) => {
      if (!inspectable(o)) return false
      if (kind === '@booking' ? !o.booking?.confirmed && !bookable.has(o.id) : kind && o.kind !== kind)
        return false
      if (criteria.some(([key, value]) => value && o.props?.[key] !== value)) return false
      if (!query) return true
      const type = building.types?.[o.kind]
      const haystack = normalize(
        [
          title(building, o),
          o.props?.aliases,
          o.kind,
          typeName(building, o.kind),
          ...(Array.isArray(type?.aliases) ? type.aliases : []),
          o.room && rooms.get(o.room)?.name,
        ].join(' ')
      )
      return words.every((w) => haystack.includes(w))
    })
    .sort((a, b) => {
      const score = (o: MapObject) => Number(o.kind === 'room') + 2 * Number(!!query && o.name === query)
      return score(b) - score(a) || a.level - b.level || byName.compare(a.name, b.name)
    })
}

export function placeLink(origin: string, building: Building, place: Place) {
  const params = new URLSearchParams({ building: building.id })
  if ('id' in place) return origin + '/p/' + encodeURIComponent(place.id) + '?' + params
  for (const key of ['level', 'x', 'y'] as const) params.set(key, String(place[key]))
  return origin + '/?' + params
}

export function readPoint(query: string, levels: number[]) {
  const params = new URLSearchParams(query)
  const [level, x, y] = ['level', 'x', 'y'].map((key) => Number(params.get(key)?.trim() || NaN))
  return levels.includes(level) && finite({ x, y }) ? { level, x, y } : undefined
}
