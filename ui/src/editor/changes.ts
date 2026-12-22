import type { Building, Edge, MapObject, Point } from '../model'
import { floorText, purpose, typeName } from '../viewer/catalog.ts'
import { untilText } from '../viewer/trip.ts'
import { isOtherSide } from '../viewer/walls.ts'
import { deskOf, edgeKey, isClosed, isItem, kidsOf, overlap, wallsOf } from './plan.ts'

export interface Change {
  id: string
  place: string
  text: string
  /** What on the plan it is about. */
  at?: Target
  /** The plan without this change. */
  revert: (b: Building) => Building
}
export type Target = Point & { id: string; level: number }
export interface Problem {
  id: string
  text: string
  isBlocking: boolean
  at?: Target
}

export const metres = (n: number) =>
  n.toLocaleString('ru-RU', { maximumFractionDigits: n < 10 ? 1 : 0 }) + ' м'
export function count(n: number, [one, few, many]: [string, string, string]) {
  const d = n % 10,
    t = n % 100
  return `${n} ${t > 10 && t < 20 ? many : d === 1 ? one : d > 1 && d < 5 ? few : many}`
}
export const seatsText = (n: number) => count(n, ['место', 'места', 'мест'])
export const changesText = (n: number) => count(n, ['изменение', 'изменения', 'изменений'])

/** "места 5-8", "место 7", or nothing for a desk without numbers. */
export function numbersText(seats: MapObject[]) {
  const names = seats.map((s) => s.name).filter(Boolean)
  const n = names.map(Number).sort((a, b) => a - b)
  if (!names.length) return ''
  if (names.length === 1) return 'место ' + names[0]
  if (n.every((v, i) => !i || v === n[i - 1] + 1)) return `места ${n[0]}–${n.at(-1)}`
  return 'места ' + names.join(', ')
}
export function nameOf(b: Building, o: MapObject): string {
  if (o.kind === 'seat') return o.name ? 'Место ' + o.name : 'Место без номера'
  if (o.kind === 'chair') return o.name || ((o.w ?? 0) > 0.7 ? 'Диван' : 'Стул')
  if (o.kind === 'desk') return o.name || ((o.h ?? 0) > 3 ? 'Стойка' : 'Стол')
  if (o.kind === 'room' || o.kind === 'corridor')
    return o.props?.title || o.name || (o.kind === 'room' ? 'Комната' : 'Коридор')
  return o.name || typeName(b, purpose(o))
}
const lower = (s: string) => s[0].toLowerCase() + s.slice(1)

const cache = new WeakMap<object, string>()
/** The same text for the same content: the order of keys and the empty values the server omits do not matter. */
export function canonical(value: unknown): string {
  if (typeof value !== 'object' || value === null) return JSON.stringify(value) ?? ''
  let text = cache.get(value)
  if (text === undefined) {
    text = Array.isArray(value)
      ? '[' + value.map(canonical).join() + ']'
      : '{' +
        Object.entries(value)
          .filter(([, v]) => v && !(typeof v === 'object' && !Object.keys(v).length))
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([k, v]) => k + ':' + canonical(v))
          .join() +
        '}'
    cache.set(value, text)
  }
  return text
}
export const same = (a: unknown, b: unknown) => a === b || canonical(a ?? {}) === canonical(b ?? {})

const length = (o: MapObject) =>
  o.polygon!.slice(1).reduce((n, p, i) => n + Math.hypot(p.x - o.polygon![i].x, p.y - o.polygon![i].y), 0)

/** Puts the listed objects back as they were, with the route points that led to them. */
function restore(before: Building, ids: string[]) {
  const wanted = new Set(ids)
  return (b: Building): Building => {
    const old = new Map(before.objects.filter((o) => wanted.has(o.id)).map((o) => [o.id, o]))
    const present = new Set(b.objects.map((o) => o.id))
    const nodes = new Map(before.nodes.map((n) => [n.id, n]))
    return {
      ...b,
      objects: b.objects
        .flatMap((o) => (wanted.has(o.id) ? (old.get(o.id) ?? []) : o))
        .concat([...old.values()].filter((o) => !present.has(o.id))),
      nodes: b.nodes.map((n) => {
        const object = nodes.get(n.id)?.object
        return !n.object && object && wanted.has(object) ? { ...n, object } : n
      }),
    }
  }
}

const describeDesk = (seats: MapObject[]) =>
  numbersText(seats) || (seats.length ? seatsText(seats.length) : '')
/** What is different in the things that do not show on the plan itself. */
function details(a: MapObject, b: MapObject) {
  const what: string[] = []
  const prop = (k: string) => (a.props?.[k] || '') !== (b.props?.[k] || '')
  if (!same(a.booking, b.booking)) what.push('привязка брони')
  if (prop('description')) what.push('описание')
  if (prop('visibleFrom') || prop('visibleUntil')) what.push('срок показа')
  if (prop('aliases')) what.push('синонимы')
  if (prop('templateId') || prop('templatePinned')) what.push('связь с шаблоном')
  return what
}

/** The draft in words, one line per thing the editor did. A desk speaks for its seats. */
export function describe(before: Building, after: Building): Change[] {
  const old = new Map(before.objects.map((o) => [o.id, o]))
  const now = new Map(after.objects.map((o) => [o.id, o]))
  const touched = [
    ...before.objects.filter((o) => !same(o, now.get(o.id))).map((o) => o.id),
    ...after.objects.filter((o) => !old.has(o.id)).map((o) => o.id),
  ]
  const isTouched = new Set(touched)
  const changes: Change[] = []
  const told = new Set<string>()
  const place = (o: MapObject) => {
    const r = o.kind === 'room' ? o : o.room ? (now.get(o.room) ?? old.get(o.room)) : undefined
    return [r && (r.name || r.props?.title), floorText(o.level)].filter(Boolean).join(' · ')
  }
  const add = (o: MapObject, text: string, ids = [o.id]) => {
    ids.forEach((id) => told.add(id))
    changes.push({ id: o.id, place: place(o), text, at: now.get(o.id), revert: restore(before, ids) })
  }

  const desks = new Set(
    touched.flatMap((id) => {
      const of = [now.get(id), old.get(id)].flatMap((o) => (o ? (deskOf(o) ?? []) : []))
      return (now.get(id) ?? old.get(id))!.kind === 'desk' ? [id] : of
    })
  )
  for (const id of desks) {
    const a = old.get(id),
      b = now.get(id)
    if (!a && !b) continue
    if ((a ?? b)!.kind !== 'desk') continue
    const was = a ? kidsOf(before.objects, id) : [],
      are = b ? kidsOf(after.objects, id) : []
    const ids = [...new Set([id, ...was.map((k) => k.id), ...are.map((k) => k.id)])].filter(
      (k) => isTouched.has(k) && !told.has(k)
    )
    if (!ids.length) continue
    const seatsWere = was.filter((k) => k.kind === 'seat'),
      seatsAre = are.filter((k) => k.kind === 'seat')
    if (!a) {
      const seats = describeDesk(seatsAre)
      add(b!, (b!.h! > 3 ? 'Новая стойка' : 'Новый стол') + (seats && ', ' + seats), ids)
      continue
    }
    const numbers = numbersText(seatsWere)
    const title = nameOf(before, a) + (numbers ? ` (${numbers})` : '')
    if (!b) {
      add(a, `${title}: ${title.startsWith('Стойка') ? 'убрана' : 'убран'}`, ids)
      continue
    }
    const what: string[] = []
    const moved = Math.hypot(a.x - b.x, a.y - b.y)
    const turn = Math.abs((b.angle ?? 0) - (a.angle ?? 0)) % 360
    if (a.w !== b.w || a.h !== b.h) what.push(`размер ${metres(b.w!)} × ${metres(b.h!)}`)
    else if (moved > 0.02) what.push(`сдвиг на ${metres(Math.max(0.1, moved))}`)
    if (Math.min(turn, 360 - turn) > 0.5) what.push('поворот')
    if (seatsWere.length !== seatsAre.length) what.push(`${seatsWere.length} → ${seatsText(seatsAre.length)}`)
    const renamed = seatsAre.filter((s) => old.has(s.id) && old.get(s.id)!.name !== s.name)
    if (renamed.length) what.push(`новые номера: ${renamed.map((s) => s.name || '—').join(', ')}`)
    const fine = [b, ...seatsAre].flatMap((o) => (old.has(o.id) ? details(old.get(o.id)!, o) : []))
    what.push(...new Set(fine))
    add(b, `${title}: ${what.join(', ') || 'правка'}`, ids)
  }

  // Rooms go first: a new one takes its own walls along.
  const isWall = (id: string) => Number((now.get(id) ?? old.get(id))?.kind === 'wall')
  const own = (b: Building, id: string) =>
    wallsOf(b.objects, id)
      .map((o) => o.id)
      .filter((w) => isTouched.has(w))
  for (const id of [...touched].sort((a, b) => isWall(a) - isWall(b))) {
    if (told.has(id)) continue
    const a = old.get(id),
      b = now.get(id),
      o = b ?? a!
    if (o.kind === 'wall') {
      if (a && b) continue
      // A wall has two sides and is told about once.
      const parts = a
        ? touched.filter((w) => w !== id && old.has(w) && !now.has(w) && isOtherSide(a, old.get(w)!))
        : []
      add(o, `${a ? 'Убрана' : 'Новая'} стена, ${metres(length(o))}`, [id, ...parts])
    } else if (!a) {
      if (isItem(o)) add(o, `Добавлено: ${lower(nameOf(after, o))}`)
      else
        add(o, `${o.kind === 'room' ? 'Новая комната' : 'Новый коридор'} ${o.name}`.trim(), [
          id,
          ...own(after, id),
        ])
    } else if (!b) add(o, `Убрано: ${lower(nameOf(before, o))}`, [id, ...own(before, id)])
    else if (!isItem(o)) {
      const what: string[] = []
      if (a.name !== b.name) what.push(`номер ${a.name || '—'} → ${b.name || '—'}`)
      if ((a.props?.title || '') !== (b.props?.title || '')) what.push(`название «${b.props?.title || '—'}»`)
      if (a.props?.subclass !== b.props?.subclass) what.push('назначение')
      what.push(...details(a, b))
      const walls = touched.filter((w) => isWall(w) && old.has(w) && now.has(w) && !told.has(w))
      const isMoved = !same(a.polygon, b.polygon)
      if (isMoved) what.push('граница')
      add(b, `${nameOf(before, a)}: ${what.join(', ') || 'правка'}`, isMoved ? [id, ...walls] : [id])
    } else {
      const what = details(a, b)
      if (a.name !== b.name)
        what.unshift(
          a.kind === 'seat' ? `номер ${a.name || '—'} → ${b.name || '—'}` : `подпись «${b.name || '—'}»`
        )
      if (a.x !== b.x || a.y !== b.y || a.level !== b.level) what.unshift('сдвиг')
      if (a.w !== b.w || a.h !== b.h) what.push('размер')
      add(b, `${nameOf(before, a)}: ${what.join(', ') || 'правка'}`)
    }
  }
  // Walls that moved without a room of their own, and what a cut left of the others.
  const walls = touched.filter((id) => !told.has(id))
  if (walls.length) add(now.get(walls[0]) ?? old.get(walls[0])!, 'Сдвинуты стены', walls)

  return [...changes, ...graphChanges(before, after, now), ...libraryChanges(before, after)]
}

const directed = (e: Edge) => e.from + '>' + e.to
const open = (e: Edge): Edge => ({ ...e, until: undefined, reason: undefined })
function graphChanges(before: Building, after: Building, now: Map<string, MapObject>): Change[] {
  const changes: Change[] = []
  const nodes = new Map(after.nodes.map((n) => [n.id, n]))
  const edges = new Map(after.edges.map((e) => [directed(e), e]))
  // A closed passage is news for everybody, so it has a line of its own.
  const closed = new Map<string, Edge[]>()
  let links = after.edges.length - before.edges.length
  let isChanged = links !== 0 || before.nodes.length !== after.nodes.length
  let fixed = 0
  for (const e of before.edges) {
    const next = edges.get(directed(e))
    if (next && same(e, next)) continue
    if (!next || !same(open(e), open(next))) {
      isChanged = true
      fixed++
    }
    if (next && (!same(e.until, next.until) || !same(e.reason, next.reason))) {
      const key = edgeKey(e)
      closed.set(key, [...(closed.get(key) ?? []), next])
    }
  }
  for (const [key, list] of closed) {
    const [e] = list
    const node = nodes.get(e.from)
    const until = e.until && isClosed(e) ? e.until : undefined
    changes.push({
      id: key,
      place: node ? floorText(node.level) : '',
      text: until
        ? `Проход закрыт ${untilText(until) || 'без срока'}` + (e.reason ? `: ${e.reason}` : '')
        : 'Проход снова открыт',
      at: node,
      revert: (b) => {
        const old = new Map(before.edges.map((v) => [directed(v), v]))
        return {
          ...b,
          edges: b.edges.map((v) => {
            const was = edgeKey(v) === key ? old.get(directed(v)) : undefined
            return was ? { ...v, until: was.until, reason: was.reason } : v
          }),
        }
      },
    })
  }
  const was = new Set(before.nodes.map((n) => n.id))
  const added = after.nodes.filter((n) => !was.has(n.id))
  const removed = before.nodes.filter((n) => !nodes.has(n.id)).length
  const moved = before.nodes.filter((n) => {
    const next = nodes.get(n.id)
    if (!next) return false
    // The point only lost its object: the line about the object tells that.
    const object = !next.object && n.object && !now.has(n.object) ? undefined : n.object
    return !same({ ...n, object }, next)
  })
  if (isChanged || added.length || removed || moved.length) {
    links = links > 0 ? links : 0
    const parts = [
      added.length && `новых точек ${added.length}`,
      removed && `убрано точек ${removed}`,
      moved.length && `изменено точек ${moved.length}`,
      links && `новых связей ${links}`,
      fixed && `изменено связей ${fixed}`,
    ].filter(Boolean)
    const at = added[0] ?? (moved[0] && nodes.get(moved[0].id))
    changes.push({
      id: 'graph',
      place: at ? floorText(at.level) : '',
      text: 'Маршруты: ' + (parts.join(', ') || 'правка связей'),
      at,
      revert: (b) => {
        const kept = new Map(b.edges.map((e) => [directed(e), e]))
        const present = new Set(b.objects.map((o) => o.id))
        return {
          ...b,
          nodes: before.nodes.map((n) =>
            n.object && !present.has(n.object) ? { ...n, object: undefined } : n
          ),
          edges: before.edges.map((e) => {
            const mine = kept.get(directed(e))
            return mine ? { ...e, until: mine.until, reason: mine.reason } : e
          }),
        }
      },
    })
  }
  return changes
}
function libraryChanges(before: Building, after: Building): Change[] {
  const list: Change[] = []
  if (!same(before.types, after.types))
    list.push({
      id: 'types',
      place: '',
      text: 'Типы объектов',
      revert: (b) => ({ ...b, types: before.types }),
    })
  if (!same(before.templates, after.templates))
    list.push({
      id: 'templates',
      place: '',
      text: 'Шаблоны мебели',
      revert: (b) => ({ ...b, templates: before.templates }),
    })
  return list
}

/** The report of the server speaks of ids and names; people know places. */
export function readReport(b: Building, messages: string[], isBlocking: boolean): Problem[] {
  const objects = new Map(b.objects.map((o) => [o.id, o]))
  const nodes = new Map(b.nodes.map((n) => [n.id, n]))
  const seen = new Set<string>()
  return messages.map((message, i) => {
    const cut = message.lastIndexOf(': ')
    const [key, text] = cut < 0 ? ['', message] : [message.slice(0, cut), message.slice(cut + 2)]
    let o = objects.get(key)
    if (!o && text.startsWith('повтор номера'))
      o = twinsOf(b).find((t) => t.name.trim() === key && !seen.has(t.id))
    if (!o && !nodes.has(key))
      o = b.objects.find((v) => v.kind === 'room' && v.name === key && !seen.has(v.id))
    if (o) seen.add(o.id)
    const node = nodes.get(key)
    const room = o?.room ? objects.get(o.room) : undefined
    const who = o
      ? [room && nameOf(b, room), nameOf(b, o)].filter(Boolean).join(', ')
      : node
        ? 'Точка маршрута №' + (b.nodes.indexOf(node) + 1)
        : key
    return { id: `${isBlocking}${i}`, text: who ? `${who}: ${text}` : text, isBlocking, at: o ?? node }
  })
}
function twinsOf(b: Building) {
  const seen = new Set<string>()
  return b.objects.filter((o) => {
    if (o.kind !== 'seat' || !o.name.trim()) return false
    const key = o.room + ':' + o.name.trim()
    return seen.has(key) || !seen.add(key)
  })
}

/** What the server does not say, only about the rooms the draft touched. */
export function advise(before: Building, after: Building): Problem[] {
  const old = new Map(before.objects.map((o) => [o.id, o]))
  const objects = new Map(after.objects.map((o) => [o.id, o]))
  const touched = after.objects.filter((o) => !same(o, old.get(o.id)))
  const problems: Problem[] = []
  const tell = (at: MapObject, text: string) =>
    problems.push({ id: 'advice' + problems.length, text, isBlocking: false, at })
  for (const id of new Set(touched.map((o) => o.room))) {
    const room = id ? objects.get(id) : undefined
    if (!room) continue
    const items = after.objects.filter((o) => o.room === id)
    const nameless = items.filter((o) => o.kind === 'seat' && !o.name)
    if (nameless.length)
      tell(
        nameless[0],
        `${nameOf(after, room)}: ${seatsText(nameless.length)} без номера, студенты их не увидят`
      )
    const desks = items.filter((o) => o.kind === 'desk')
    const crossed = desks.find((d, i) => desks.slice(i + 1).some((e) => overlap(d, e)))
    if (crossed) tell(crossed, `${nameOf(after, room)}: столы стоят друг на друге`)
  }
  for (const o of touched) if (o.kind === 'desk' && !o.room) tell(o, `${nameOf(after, o)} стоит вне комнаты`)
  return problems
}
