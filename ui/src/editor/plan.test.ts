import test from 'node:test'
import assert from 'node:assert/strict'
import type { Building, MapObject } from '../model'
import { advise, describe, readReport, same } from './changes.ts'
import {
  applyEdits,
  build,
  dragCorner,
  FURNITURE,
  kidsOf,
  movers,
  removeAll,
  rename,
  roomOf,
  seat,
  seatsOn,
  settle,
  snap,
  wallsOf,
} from './plan.ts'

const at = (x: number, y: number) => ({ x, y })
const [room, ...walls] = roomOf([at(0, 0), at(10, 0), at(10, 6), at(0, 6)], 1)
const empty: Building = {
  id: 'b',
  name: 'Корпус',
  lat: 0,
  lon: 0,
  bearing: 0,
  objects: [{ ...room, name: '101' }, ...walls],
  types: {},
  nodes: [],
  edges: [],
}
const four = FURNITURE.find((t) => t.id === 'four')!
const put = (b: Building, x: number, y: number, names: string[] = []) => {
  const items = settle(b.objects, build(b, four, { x, y, angle: 0, level: 1 }))
  let n = 0
  return applyEdits(
    b,
    items.map((o) => (o.kind === 'seat' ? { ...o, name: names[n++] ?? '' } : o))
  )
}
const deskIn = (b: Building) => b.objects.findLast((o) => o.kind === 'desk')!
const find = (b: Building, id: string) => b.objects.find((o) => o.id === id)
const booked = (o: MapObject, target: number): MapObject => ({
  ...o,
  booking: { category: 5, target, confirmed: true },
})

test('a desk comes with seats that stand at it and in its room', () => {
  const b = put(empty, 3, 3)
  const desk = deskIn(b)
  const kids = kidsOf(b.objects, desk.id)
  assert.equal(kids.length, 4)
  assert.ok(kids.every((s) => s.room === room.id && s.anchor?.kind === 'parent'))
  const moved = applyEdits(b, [{ ...desk, x: 5, angle: 90 }])
  const [before, after] = [kids[0], find(moved, kids[0].id)!]
  // A quarter turn puts what was on the left of the desk above it.
  assert.ok(Math.abs(after.x - (5 - (before.y - 3))) < 1e-3)
  assert.ok(Math.abs(after.y - (3 + (before.x - 3))) < 1e-3)
})

test('another number of seats keeps who sits there, a new seat has no number', () => {
  const b = put(empty, 3, 3, ['1', '2', '3', '4'])
  const desk = deskIn(b)
  const next = applyEdits(b, seat(desk, desk, kidsOf(b.objects, desk.id), 3, 1))
  const kids = kidsOf(next.objects, desk.id)
  assert.deepEqual(
    seatsOn(desk, kids, 'left').map((s) => s.name),
    ['1', '2', '']
  )
  assert.deepEqual(
    seatsOn(desk, kids, 'right').map((s) => s.name),
    ['3']
  )
})

test('a renamed seat asks to confirm its booking again', () => {
  const s = booked({ id: 's', kind: 'seat', name: '1', level: 1, ...at(1, 1) }, 1)
  assert.equal(rename(s, '1').booking?.confirmed, true)
  assert.deepEqual(rename(s, '2').booking, { category: 5, target: 1, confirmed: false })
})

test('what stood on a removed object goes with it, links to it do not dangle', () => {
  const [door] = build(
    empty,
    { id: 'door', name: '', kind: 'door', w: 0, h: 0 },
    { ...at(5, 0.1), angle: 0, level: 1 }
  )
  assert.equal(door.anchor?.id, walls[0].id)
  let b = put(applyEdits(empty, [door]), 3, 3, ['1'])
  b = { ...b, nodes: [{ id: 'n', level: 1, ...at(5, 0), object: door.id }] }
  const next = removeAll(b, [find(b, room.id)!])
  // The room takes its walls, the walls their door; the furniture stays outside of any room.
  assert.equal(next.objects.filter((o) => ['room', 'wall', 'door'].includes(o.kind)).length, 0)
  assert.equal(next.objects.length, 5)
  assert.ok(next.objects.every((o) => !o.room))
  assert.equal(next.nodes[0].object, undefined)
})

test('a new room gets a wall on every side, it moves with them and shares its corners', () => {
  assert.equal(walls.length, 4)
  assert.ok(walls.every((w) => w.polygon?.length === 2 && w.h === 0.15 && w.room === room.id))
  assert.equal(wallsOf(empty.objects, room.id).length, 4)
  assert.equal(movers(empty.objects, [find(empty, room.id)!]).length, 5)
  const edits = dragCorner(empty.objects, at(10, 6), at(12, 7))
  assert.equal(edits.length, 3)
  assert.deepEqual(edits[0].polygon![2], at(12, 7))
})

test('a desk is pulled to the wall and into line with its neighbour, never to a slanted one', () => {
  const desk: MapObject = { id: 'd', kind: 'desk', name: '', level: 1, ...at(1.08, 3), w: 2, h: 1 }
  const other = { ...desk, id: 'o', ...at(5, 3.1) }
  const p = snap(desk, room, [other], 0.2)
  assert.ok(Math.abs(p.x - 1) < 1e-9 && Math.abs(p.y - 3.1) < 1e-9)
  assert.equal(p.guides.length, 2)
  assert.equal(snap({ ...desk, angle: 30 }, room, [other], 0.2).guides.length, 0)
})

test('one line of the list per thing done, and each can be taken back alone', () => {
  const before = put(empty, 3, 3, ['1', '2', '3', '4'])
  const desk = deskIn(before)
  assert.deepEqual(describe(before, structuredClone(before)), [])
  let after = applyEdits(before, [{ ...desk, x: 4 }])
  after = put(after, 8, 3, ['5'])
  after = applyEdits(after, [{ ...find(after, room.id)!, name: '102' }])
  const changes = describe(before, after)
  assert.deepEqual(
    changes.map((c) => c.text),
    ['Стол (места 1–4): сдвиг на 1 м', 'Новый стол, место 5', '101: номер 101 → 102']
  )
  assert.equal(changes[0].place, '102 · 2 этаж')
  for (const c of changes) {
    const left = describe(before, c.revert(after)).map((v) => v.id)
    assert.deepEqual(
      left,
      changes.filter((v) => v !== c).map((v) => v.id)
    )
  }
  assert.ok(same(changes.reduce((b, c) => c.revert(b), after).objects, before.objects))
})

test('a closed passage is told apart from other work on the routes', () => {
  const link = (from: string, to: string) => ({ from, to, kind: 'walk', distance: 3 })
  const before: Building = {
    ...empty,
    nodes: [
      { id: 'a', level: 1, ...at(1, 1) },
      { id: 'z', level: 1, ...at(4, 1) },
    ],
    edges: [link('a', 'z'), link('z', 'a')],
  }
  const until = new Date(2999, 0, 6).toISOString()
  const shut = { ...before, edges: before.edges.map((e) => ({ ...e, until, reason: 'ремонт' })) }
  const [change, ...rest] = describe(before, shut)
  assert.equal(change.text, 'Проход закрыт по 5 января: ремонт')
  assert.equal(rest.length, 0)
  assert.ok(same(change.revert(shut).edges, before.edges))
  const longer = { ...shut, edges: shut.edges.map((e) => ({ ...e, distance: 9 })) }
  const [first, second] = describe(before, longer)
  assert.equal(second.text, 'Маршруты: изменено связей 2')
  // Taking the work on the graph back leaves the passage closed.
  assert.deepEqual(
    describe(before, second.revert(longer)).map((c) => c.id),
    [first.id]
  )
})

test('the report names places instead of ids and advice covers only touched rooms', () => {
  const b = put(empty, 3, 3, ['1', '2', '3'])
  const s = b.objects.find((o) => o.name === '2')!
  const [problem] = readReport(b, [`${s.id}: место вне помещения`], true)
  assert.equal(problem.text, '101, Место 2: место вне помещения')
  assert.equal(problem.at?.id, s.id)
  assert.equal(readReport(b, ['слишком большой план'], true)[0].text, 'слишком большой план')
  assert.deepEqual(advise(b, b), [])
  assert.equal(advise(empty, b)[0].text, '101: 1 место без номера, студенты их не увидят')
  assert.ok(advise(b, put(b, 3.5, 3, ['7', '8', '9', '10'])).some((p) => p.text.includes('друг на друге')))
})
