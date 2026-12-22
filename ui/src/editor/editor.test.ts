import test from 'node:test'
import assert from 'node:assert/strict'
import type { Building, MapObject as Item } from '../model'
import { align, attach, copyGroup, descendants, removeObjects, transform, update, zero } from './geometry.ts'
import { makeTemplate, place, readLibrary, resizeTemplate } from './library.ts'
import { wallOutlines } from '../viewer/walls.ts'

const room: Item = {
  id: 'room',
  kind: 'room',
  name: '1302',
  level: 2,
  x: 5,
  y: 5,
  polygon: [zero, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }],
}
const desk: Item = { id: 'desk', kind: 'desk', name: '', level: 2, x: 4, y: 3, w: 2, h: 1, room: 'room' }
const seat: Item = attach(
  {
    id: 'seat',
    kind: 'seat',
    name: '7',
    level: 2,
    x: 4.5,
    y: 3,
    w: 0.5,
    h: 0.5,
    room: 'room',
    isu: 'bad',
    source: 'old',
    booking: { category: 1262, target: 7, confirmed: true },
  },
  desk,
  'parent'
)
const fixture: Building = {
  id: 'b',
  name: 'Map',
  objects: [room, desk, seat],
  lat: 0,
  lon: 0,
  bearing: 0,
  types: {},
  nodes: [],
  edges: [],
}

test('desk moves a workspace rigidly, not the room or logical siblings', () => {
  const result = transform(fixture.objects, ['desk'], { x: 1, y: 2 }, 90)
  assert.equal(result[0], room)
  assert.deepEqual([result[2].x, result[2].y, result[2].angle, result[2].w], [5, 5.5, 90, 0.5])
  assert.equal(result[2].booking, seat.booking)
  assert.equal(result[2].id, seat.id)
  assert.deepEqual(transform(fixture.objects, ['desk', 'seat'], { x: 1, y: 2 }, 90), result)
  assert.equal(removeObjects(fixture, ['desk']).objects[1].anchor?.id, 'desk')
  assert.deepEqual([...descendants(fixture.objects, ['desk'])], ['desk', 'seat'])
})

test('dragging a child updates its local frame for subsequent moves', () => {
  const turned = transform(fixture.objects, ['desk'], zero, 90)
  const moved = transform(turned, ['seat'], { x: 0, y: 0.25 })
  assert.deepEqual(moved[2].anchor, { kind: 'parent', id: 'desk', x: 0.75, y: 0 })
  assert.equal(transform(moved, ['desk'], zero, -90)[2].x, 4.75)
})

test('corners and wall offsets follow geometry, lost anchor does not snap elsewhere', () => {
  const wall: Item = {
    id: 'w',
    kind: 'wall',
    level: 2,
    name: '',
    x: 3,
    y: 0,
    polygon: [zero, { x: 6, y: 0 }],
  }
  const [door] = place({ ...fixture, objects: [room, wall] }, 'door', 2, { x: 2, y: 0.12 })
  assert.deepEqual(door.anchor, { kind: 'wall', id: wall.id, x: 2, y: 0 })
  const socket = attach({ ...desk, id: 's', kind: 'socket' }, wall, 'corner', 1)
  const rotated = update([wall, door, socket], [{ ...wall, polygon: [zero, { x: 0, y: 6 }] }])
  assert.deepEqual(
    rotated.map((o) => [o.x, o.y]),
    [
      [3, 0],
      [0, 2],
      [0, 6],
    ]
  )
  assert.equal(rotated[1].angle, 90)
  const shortened = update(rotated, [{ ...wall, polygon: [zero, { x: 0, y: 1 }] }])
  assert.deepEqual(shortened[1], rotated[1])
  assert.equal(shortened[2].y, 1)
})

test('alignment, distribution and placement use metric coordinates', () => {
  const desks = [desk, { ...desk, x: 8, id: 'b' }, { ...desk, x: 7, id: 'c' }]
  assert.deepEqual(
    align(desks, ['desk', 'b', 'c'], 'x', true).map((d) => d.x),
    [4, 8, 6]
  )
  assert.deepEqual(
    align(desks, ['desk', 'b', 'c'], 'x', false).map((d) => d.x),
    [6, 6, 6]
  )
  assert.equal(place(fixture, 'socket', 2, { x: 4, y: 2 })[0].room, room.id)
  assert.equal(place(fixture, 'socket', 1, { x: 4, y: 2 })[0].room, undefined)
})

test('layout transfer scrubs identities, preserves local offsets and remaps only internal links', () => {
  const template = makeTemplate('Стол', [desk, seat])
  const json = JSON.stringify({ format: 'studio/layout-1', objects: template.objects })
  for (const key of ['booking', 'source', 'isu', 'target']) assert.equal(json.includes(key), false)
  const result = readLibrary(json, fixture, 2, { x: 7, y: 8 })
  const [a, b] = result.objects.slice(3)
  assert.notEqual(a.id, desk.id)
  assert.notEqual(b.id, seat.id)
  assert.equal(b.anchor?.id, a.id)
  assert.deepEqual([a.x, a.y, b.x, b.y, b.name, b.room], [7, 8, 7.5, 8, '', room.id])
  assert.equal(copyGroup([seat], 2, zero)[0].anchor, undefined)
  assert.equal(fixture.objects.length, 3)
})

test('invalid layout input cannot replace the building', () => {
  for (const objects of [
    [seat, seat],
    [{ ...seat, x: null }],
    [{ ...seat, kind: 'constructor' }],
    [{ ...seat, props: { bogus: 42 } }],
  ]) {
    assert.throws(() => readLibrary(JSON.stringify({ format: 'studio/layout-1', objects }), fixture, 2, zero))
  }
  assert.throws(() => readLibrary(JSON.stringify(fixture), fixture, 2, zero))
})

test('template edits preserve workspace bindings, pinned versions, local overrides and detached instances', () => {
  const base = { ...fixture, templates: { group: makeTemplate('Рабочее место', [seat]) } }
  const [instance] = place(base, 'group', 2, desk)
  const objects = [
    { ...instance, booking: seat.booking, name: '9' },
    { ...instance, id: 'pin', props: { ...instance.props, templatePinned: 'true' } },
    { ...instance, id: 'override', props: { ...instance.props, templateOverride: 'true' } },
    seat,
  ]
  const next = resizeTemplate({ ...base, objects }, 'group', 1.25, 1.3)
  assert.equal(next.templates?.group.version, 2)
  assert.equal(next.objects[0].w, 1.25)
  assert.equal(next.objects[0].booking, seat.booking)
  assert.equal(next.objects[0].name, '9')
  assert.deepEqual(next.objects.slice(1), objects.slice(1))
})

test('seat placement recognizes exactly one desk and duplication moves both', () => {
  const [o] = place(fixture, 'seat', 2, { x: 4, y: 3 })
  assert.equal(o.anchor?.id, desk.id)
  const [d, s] = copyGroup([desk, o], 2, { x: 2, y: 1 }, fixture.objects)
  assert.equal(s.anchor?.id, d.id)
  const [ambiguous] = place({ ...fixture, objects: [desk, { ...desk, id: 'd2' }] }, 'seat', 2, desk)
  assert.equal(ambiguous.anchor, undefined)
})

test('inserting a vertex preserves corner identity but removing that corner demands reconciliation', () => {
  const socket = attach({ ...desk, id: 's', kind: 'socket' }, room, 'corner', 2)
  const inserted = { ...room, polygon: [{ x: 0, y: 2 }, ...room.polygon!] }
  const result = update([room, socket], [inserted])
  assert.equal(result[1].anchor?.x, 3)
  const removed = { ...room, polygon: inserted.polygon.filter((_, i) => i !== 3) }
  const orphan = update(result, [removed])[1]
  assert.equal(orphan.anchor?.x, -1)
  assert.equal(orphan.y, socket.y)
})

test('resizing a desk within an arrangement leaves other parts intact', () => {
  const base = { ...fixture, templates: { group: makeTemplate('Группа', [desk, seat]) } }
  const objects = place(base, 'group', 2, desk)
  const next = resizeTemplate({ ...base, objects }, 'group', 3, 2, base.templates.group.objects[0].id)
  assert.equal(next.objects[0].w, 3)
  assert.equal(next.objects[1], objects[1])
  assert.equal(next.templates?.group.objects[1].w, seat.w)
})

test('25k edges join into outlines at once and stay individually editable', () => {
  // Bars of four edges, the way the importer cuts them.
  const walls: Item[] = Array.from({ length: 25000 }, (_, i) => {
    const x = (i >> 2) * 2
    const ring = [
      { x, y: 0 },
      { x, y: 0.2 },
      { x: x + 1.5, y: 0.2 },
      { x: x + 1.5, y: 0 },
    ]
    const [a, b] = [ring[i % 4], ring[(i + 1) % 4]]
    return {
      id: 'wall-' + i,
      kind: 'wall',
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      name: '',
      level: 2,
      polygon: [a, b],
      props: { connects: 'north,south' },
    }
  })
  const started = performance.now()
  assert.equal(wallOutlines(walls).length, 6250)
  assert.ok(performance.now() - started < 3000)
  const [door] = place({ ...fixture, objects: walls }, 'door', 2, { x: 2000.7, y: 0.3 })
  assert.equal(door.anchor?.id, 'wall-4001')
  const moved = transform([...walls, door], ['wall-4001'], { x: 0, y: 1 })
  assert.equal(moved.at(-1)?.y, 1.2)
  assert.equal(moved[4001].props?.connects, 'north,south')
  assert.equal(moved[4002], walls[4002])
})
