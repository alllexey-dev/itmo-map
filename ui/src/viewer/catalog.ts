import type { Building, Kind, MapObject, Point } from '../model'
import type { Place } from './routes'
import { orient } from '../frame.ts'

export const floor = (level: number) => (level >= 0 ? level + 1 : level)
export const floorText = (level: number) => floor(level) + ' этаж'
export const numbered = (label: string) => /^\d[\dА-Яа-яЁёA-Za-z./-]{0,12}$/u.test(label.trim())

// The ITMO layers describe geometry (a canteen is a room). The legend,
// search and entrance lookup need the function of a place, not that geometry.
const useBySubclass: Record<string, string> = {
  restroom: 'toilet',
  'restroom.unisex': 'toilet',
  'restroom.male': 'toilet',
  'restroom.female': 'toilet',
  first_aid_kit: 'aid',
  healthcare: 'health',
  drinking_water: 'cooler',
  canteen: 'food',
  food: 'food',
  studentservices: 'student',
  coworking: 'coworking',
  accelerator: 'coworking',
  conference: 'hall',
  conferenceroom: 'hall',
  meetingroom: 'meeting',
  library: 'library',
  lift: 'lift',
  elevator: 'lift',
  entrance: 'entrance',
  cloakroom: 'cloakroom',
  stairs: 'stairs',
  atm: 'atm',
  bicycle_parking: 'bike',
  office: 'office',
  education: 'room',
  museum: 'museum',
  printer: 'printer',
  recreation: 'lounge',
}
type LegendEntry = [string, string, string, string]
const legend: Record<string, LegendEntry> = {
  room: ['Аудитория', 'Аудитории', 'ауд кабинет класс пара', 'room'],
  office: ['Кабинет', 'Кабинеты', 'офис ауд аудитория кафедра', 'room'],
  meeting: ['Переговорная', 'Переговорные', 'встреча переговорка', 'work'],
  hall: ['Зал', 'Залы', 'конференц-зал амфитеатр', 'culture'],
  coworking: [
    'Коворкинг',
    'Коворкинги',
    'коворк работа рабочее пространство coworking тихо посидеть',
    'work',
  ],
  library: ['Библиотека', 'Библиотеки', 'книги читальный зал', 'work'],
  lounge: ['Зона отдыха', 'Зоны отдыха', 'диван отдохнуть', 'work'],
  food: ['Столовая', 'Еда', 'кафе еда поесть обед буфет столовые', 'food'],
  toilet: ['Туалет', 'Туалеты', 'уборная wc санузел туалеты', 'wc'],
  cooler: ['Питьевая вода', 'Вода', 'кулер пить питьевая вода', 'water'],
  entrance: ['Вход', 'Входы', 'выйти выход дверь входы', 'entry'],
  cloakroom: ['Гардероб', 'Гардеробы', 'вешалка одежда пальто', 'service'],
  aid: ['Аптечка', 'Аптечки', 'первая помощь медицина', 'aid'],
  health: ['Медпункт', 'Медпункты', 'врач медицина мед помощь здоровье', 'aid'],
  student: ['Студофис', 'Студофис', 'студенческий офис справки', 'service'],
  bike: ['Велопарковка', 'Велопарковки', 'велосипед', 'service'],
  atm: ['Банкомат', 'Банкоматы', 'банк деньги наличные', 'service'],
  printer: ['Принтер', 'Принтеры', 'печать распечатать копир', 'service'],
  museum: ['Музей', 'Музеи', 'выставка', 'culture'],
  door: ['Дверь', 'Двери', '', 'room'],
  stairs: ['Лестница', 'Лестницы', 'ступени', 'transit'],
  lift: ['Лифт', 'Лифты', 'подъемник', 'transit'],
  seat: ['Место', 'Рабочие места', 'рабочее место', 'work'],
  desk: ['Стол', 'Столы', 'стол', 'room'],
  chair: ['Стул', 'Стулья', 'стул', 'room'],
  socket: ['Розетка', 'Розетки', 'зарядка электричество', 'service'],
  wall: ['Стена', 'Стены', '', 'room'],
  corridor: ['Коридор', 'Коридоры', 'переход', 'room'],
  poi: ['Объект', 'Другие места', '', 'service'],
  '@booking': ['С бронированием', 'С бронированием', 'забронировать', 'work'],
}
const def = (k: string) => (Object.hasOwn(legend, k) ? legend[k] : undefined)
export function purpose(o: MapObject) {
  const sub = o.props?.subclass || ''
  if (['room', 'corridor', 'poi'].includes(o.kind) && Object.hasOwn(useBySubclass, sub))
    return useBySubclass[sub]
  return o.kind
}
export const tone = (k: string) => def(k)?.[3] || 'service'
export const typeName = (b: Building, k: string) => b.types?.[k]?.name || def(k)?.[0] || 'Объект'
export const groupName = (b: Building, k: string) => b.types?.[k]?.name || def(k)?.[1] || 'Другие объекты'
export function isObject(p?: Place): p is MapObject {
  return !!p && 'id' in p
}
export function title(b: Building, place: Place) {
  if (!isObject(place)) return 'Точка на плане'
  const k = purpose(place)
  const name = place.name.trim()
  const t = place.props?.title?.trim()
  if (k === 'seat') return name ? 'Место ' + name : 'Рабочее место'
  if (k === 'toilet' && !numbered(name)) {
    if (place.props?.subclass === 'restroom.unisex') return 'Общий туалет'
    if (place.props?.subclass === 'restroom.male') return 'Мужской туалет'
    if (place.props?.subclass === 'restroom.female') return 'Женский туалет'
  }
  return [name, t !== name ? t : ''].filter(Boolean).join(' · ') || typeName(b, k)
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
    (!o.props || Object.values(o.props).every((v) => typeof v === 'string')) &&
    (!o.polygon || (Array.isArray(o.polygon) && o.polygon.every(finite))) &&
    (!visibleFrom || Date.parse(visibleFrom) <= now) &&
    (!visibleUntil || Date.parse(visibleUntil) > now)
  )
}
export function inspectable(o: MapObject) {
  const k = purpose(o)
  if (k === 'wall' || o.props?.subclass === 'opentobelow') return false
  if (k === 'corridor') return !!o.name && !numbered(o.name) && !/^коридор|^(-?\d+) этаж$/i.test(o.name)
  if (['seat', 'chair', 'desk', 'door', 'room', 'poi', 'office'].includes(k))
    return !!(o.name.trim() || o.props?.title || o.booking?.confirmed)
  return true
}
export function fields(kind?: Kind) {
  return (Array.isArray(kind?.fields) ? kind.fields : [])
    .filter((f) => typeof f === 'string')
    .map((f) => {
      const [key, type = 'string'] = f.split(':')
      return { key, type }
    })
}
export const format = (v: string) => (v === 'true' ? 'Да' : v === 'false' ? 'Нет' : v)
const byName = new Intl.Collator('ru', { numeric: true })
export const normalize = (s: string) =>
  s
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replace(/[№#.,·()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
export const placeOrder = [
  '@booking',
  'coworking',
  'food',
  'toilet',
  'cooler',
  'entrance',
  'cloakroom',
  'student',
  'library',
  'meeting',
  'hall',
  'printer',
  'health',
  'aid',
  'atm',
  'stairs',
  'lift',
  'room',
  'office',
]
export type Index = ReturnType<typeof indexPlaces>
export function indexPlaces(b: Building) {
  const objects = new Map(b.objects.map((o) => [o.id, o]))
  const namedRooms = b.objects.filter((o) => o.kind === 'room' && numbered(o.name))
  const bookable = new Set(b.objects.filter((o) => o.booking?.confirmed).map((o) => o.room))
  const count = new Map<string, number>()
  const candidates = b.objects.filter(inspectable)
  const details = new Map<string, string>()
  const add = (k: string) => count.set(k, (count.get(k) || 0) + 1)
  const records = candidates.map((o) => {
    const k = purpose(o),
      type = b.types?.[k]
    const room = o.room ? objects.get(o.room) : undefined
    const name = title(b, o)
    const booking = o.booking?.confirmed || bookable.has(o.id)
    if (booking) add('@booking')
    add(k)
    const label = typeName(b, k)
    let hint = room?.name ? 'Комната ' + room.name : ''
    if (!hint && !numbered(o.name) && !['entrance', 'room', 'corridor'].includes(k)) {
      let distance = 35
      for (const x of namedRooms)
        if (x.level === o.level && x !== o) {
          const d = Math.hypot(x.x - o.x, x.y - o.y)
          if (d < distance) {
            distance = d
            hint = 'у ' + x.name
          }
        }
    }
    if (!hint && normalize(name) !== normalize(label) && !normalize(name).includes(normalize(label)))
      hint = label
    details.set(o.id, [floorText(o.level), hint].filter(Boolean).join(' · '))
    const hay = normalize(
      [
        name,
        label,
        groupName(b, k),
        def(k)?.[2],
        o.props?.aliases,
        o.props?.['name:en'],
        ...(Array.isArray(type?.aliases) ? type.aliases : []),
        room?.name,
        booking ? 'бронь бронирование забронировать' : '',
      ].join(' ')
    )
    return { o, k, name, hay, booking }
  })
  // Several facilities can share a name and a landmark. Distinguish their
  // entrances in the actual screen orientation, never by upstream record order.
  const duplicates = new Map<string, MapObject[]>()
  for (const { o, name } of records) {
    if (numbered(o.name)) continue
    const key = name + '|' + details.get(o.id)
    const group = duplicates.get(key) || []
    group.push(o)
    duplicates.set(key, group)
  }
  for (const group of duplicates.values()) {
    if (group.length < 2) continue
    const oriented = group.map((o) => ({ o, ...orient(o, -b.bearing) }))
    const span = (key: 'x' | 'y') =>
      Math.max(...oriented.map((p) => p[key])) - Math.min(...oriented.map((p) => p[key]))
    const axis = span('x') >= span('y') ? 'x' : 'y'
    if (span(axis) < 0.1) continue
    oriented
      .sort((a, b) => a[axis] - b[axis])
      .forEach(({ o }, i) => {
        const part =
          group.length <= 3
            ? i === 0
              ? axis === 'x'
                ? 'слева'
                : 'сверху'
              : i === group.length - 1
                ? axis === 'x'
                  ? 'справа'
                  : 'снизу'
                : 'по центру'
            : i + 1 + '-й ' + (axis === 'x' ? 'слева' : 'сверху')
        details.set(o.id, details.get(o.id) + ' · ' + part)
      })
  }
  const categories = [...count.keys()].sort((a, c) => {
    const priority = (v: string) => (placeOrder.includes(v) ? placeOrder.indexOf(v) : 13)
    return priority(a) - priority(c) || byName.compare(groupName(b, a), groupName(b, c))
  })
  return { records, objects, details, count, categories }
}
export function findPlaces(
  index: Index,
  text: string,
  kind = '',
  filters: Record<string, string> = {},
  level?: number
) {
  const q = normalize(text),
    words = q
      .split(' ')
      .filter((w) => !['ауд', 'аудитория', 'кабинет', 'каб'].includes(w) || !/[0-9]/.test(q)),
    entries = Object.entries(filters)
  const score = (o: MapObject) => {
    const n = normalize(o.name)
    if (q && words.length === 1 && words[0] === n && numbered(n)) return 100 + (o.kind === 'room' ? 5 : 0)
    if (q && numbered(q) && n.startsWith(q)) return 80
    if (
      q &&
      [n, normalize(o.props?.title || '')].some((s) => s.split(' ').some((word) => word.startsWith(q)))
    )
      return 70
    return 0
  }
  return index.records
    .filter((r) => {
      if (kind === '@booking' ? !r.booking : kind && kind !== r.k) return false
      if (entries.some(([key, val]) => val && r.o.props?.[key] !== val)) return false
      return !q || words.every((w) => r.hay.includes(w))
    })
    .map((r) => r.o)
    .sort((a, b) => {
      const near = (o: MapObject) => (level === undefined ? o.level : Math.abs(o.level - level))
      return (
        score(b) - score(a) ||
        near(a) - near(b) ||
        a.level - b.level ||
        Number(b.kind === 'room') - Number(a.kind === 'room') ||
        byName.compare(a.name, b.name)
      )
    })
}
export const search = (b: Building, text: string, kind = '', filters: Record<string, string> = {}) =>
  findPlaces(indexPlaces(b), text, kind, filters)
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
