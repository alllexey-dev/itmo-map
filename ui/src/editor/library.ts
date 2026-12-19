import type { Building, MapObject as Item, Point, Template } from '../model'
import {
  attach,
  rotate,
  bounds,
  copyGroup,
  minus,
  nearestWall,
  outline,
  roomAt,
  uid,
  zero,
} from './geometry.ts'

export const presets: Record<string, [string, number, number]> = {
  desk: ['Стол', 1.5, 0.75],
  seat: ['Место', 0.6, 0.6],
  chair: ['Стул', 0.55, 0.55],
  socket: ['Розетка', 0.25, 0.25],
  cooler: ['Кулер', 0.55, 0.55],
  aid: ['Аптечка', 0.35, 0.35],
  entrance: ['Вход', 1, 1],
  lift: ['Лифт', 1.3, 1.3],
  stairs: ['Лестница', 1.3, 1.3],
  room: ['Помещение', 6, 4],
  corridor: ['Коридор', 8, 2],
  wall: ['Стена', 3, 0.15],
  door: ['Дверь', 0.95, 0.18],
}
export function label(b: Building, k: string) {
  return b.types[k]?.name || presets[k]?.[0] || k
}
export function place(b: Building, k: string, level: number, p: Point): Item[] {
  const template = b.templates?.[k]
  if (template) {
    const group = uid()
    return copyGroup(template.objects, level, p, b.objects).map((o, i) => ({
      ...o,
      props: {
        ...o.props,
        templateId: k,
        templateVersion: String(template.version),
        templateKey: template.objects[i].id,
        templateGroup: group,
      },
    }))
  }
  const [, w, h] = presets[k] || ['', 0.6, 0.6]
  const item: Item = { x: p.x, y: p.y, kind: k, id: uid(), level, w, h, name: '' }
  if (k === 'room' || k === 'corridor') item.polygon = outline(item)
  else if (k === 'wall')
    item.polygon = [
      { x: p.x - w / 2, y: p.y },
      { x: p.x + w / 2, y: p.y },
    ]
  else {
    item.room = roomAt(b.objects, level, p)
    if (k === 'seat') {
      const desks = b.objects.filter((o) => {
        if (o.kind !== 'desk' || o.level !== level) return false
        const local = rotate(minus(p, o), -(o.angle || 0))
        return Math.abs(local.x) <= (o.w || 0.6) / 2 && Math.abs(local.y) <= (o.h || 0.6) / 2
      })
      if (desks.length === 1) return [attach(item, desks[0], 'parent')]
    }
    if (k === 'door') return [nearestWall(b.objects, item) || item]
  }
  return [item]
}
export function makeTemplate(name: string, items: Item[]): Template {
  const delta = minus(zero, bounds(items.flatMap(outline)))
  return { name, version: 1, objects: copyGroup(items, 0, delta, [], true) }
}

export function instances(b: Building, key: string, part: string) {
  return b.objects.filter(
    (o) =>
      o.props?.templateId === key &&
      o.props.templateKey === part &&
      o.props.templatePinned !== 'true' &&
      o.props.templateOverride !== 'true'
  )
}
export function resizeTemplate(
  b: Building,
  key: string,
  w: number,
  h: number,
  part = b.templates![key].objects[0].id
): Building {
  const template = b.templates![key]
  const version = template.version + 1
  const modified = new Set(instances(b, key, part))
  return {
    ...b,
    templates: {
      ...b.templates,
      [key]: {
        ...template,
        version,
        objects: template.objects.map((o) => (o.id === part ? { ...o, w, h } : o)),
      },
    },
    objects: b.objects.map((o) =>
      modified.has(o) ? { ...o, w, h, props: { ...o.props, templateVersion: String(version) } } : o
    ),
  }
}

export function exportJSON(data: unknown, name: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.download = name + '.json'
  link.href = url
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 500)
}

// Import as new, unbound furniture. Never take the file's building identity or custom types.
export function readLibrary(json: string, b: Building, level: number, center: Point): Building {
  if (json.length > 2_000_000) throw Error('Файл больше 2 МБ')
  const file = JSON.parse(json)
  const bad = () => {
    throw Error('Неверный формат или неизвестный тип объекта')
  }
  const check = (objects: Item[]) => {
    if (!Array.isArray(objects) || !objects.length || objects.length > 2000) return bad()
    for (const o of objects) {
      if (
        !o ||
        typeof o.id !== 'string' ||
        !o.id ||
        typeof o.kind !== 'string' ||
        !(Object.hasOwn(presets, o.kind) || Object.hasOwn(b.types, o.kind)) ||
        typeof o.name !== 'string' ||
        ![o.x, o.y, o.angle ?? 0, o.w ?? 1, o.h ?? 1].every(Number.isFinite) ||
        [o.x, o.y, o.w || 1, o.h || 1].some((v) => Math.abs(v) > 1e5) ||
        (o.w ?? 1) <= 0 ||
        (o.h ?? 1) <= 0 ||
        (o.props &&
          (typeof o.props !== 'object' ||
            Array.isArray(o.props) ||
            Object.values(o.props).some((v) => typeof v !== 'string'))) ||
        (o.anchor &&
          (!['parent', 'wall', 'corner'].includes(o.anchor.kind) ||
            ![o.anchor.x, o.anchor.y].every(Number.isFinite))) ||
        (o.polygon &&
          (!Array.isArray(o.polygon) ||
            o.polygon.length < (o.kind === 'wall' ? 2 : 3) ||
            o.polygon.some((p) => ![p.x, p.y].every(Number.isFinite))))
      )
        return bad()
    }
    if (new Set(objects.map((o) => o.id)).size !== objects.length) return bad()
    const all = new Map(objects.map((o) => [o.id, o]))
    for (const o of objects) {
      const seen = new Set<string>()
      let ancestor: Item | undefined = o
      while (ancestor?.anchor) {
        if (seen.has(ancestor.id) || seen.size >= 256) return bad()
        seen.add(ancestor.id)
        ancestor = all.get(ancestor.anchor.id)
        if (!ancestor) return bad()
      }
    }
    return objects.map(({ kind, id, x, y, w, h, angle, polygon, name, room, anchor, props }) => ({
      kind,
      id,
      x,
      y,
      w,
      h,
      angle,
      polygon,
      name,
      room,
      anchor,
      props,
      level,
    }))
  }
  if (file.format === 'studio/layout-1') {
    const items = check(file.objects)
    return {
      ...b,
      objects: b.objects.concat(
        copyGroup(items, level, minus(center, bounds(items.flatMap(outline))), b.objects, true)
      ),
    }
  }
  if (file.format === 'studio/templates-1' && Array.isArray(file.templates)) {
    const templates = { ...b.templates }
    for (const t of file.templates) {
      if (typeof t.name !== 'string' || !t.name.trim()) return bad()
      templates[uid()] = makeTemplate(t.name, check(t.objects))
    }
    return { ...b, templates }
  }
  return bad()
}
