import test from 'node:test'
import assert from 'node:assert/strict'
import type { Building, Edge, MapObject } from '../model'
import { directions, nearby, routes } from './routes.ts'
import { fields, placeLink, readPoint, search, title, visible } from './catalog.ts'

function object(id: string, kind: string, x: number, level = 2): MapObject {
  return { id, kind, x, y: 1, level, name: id }
}

const entrance = object('entry', 'entrance', 0, 1)
const room = { ...object('room-a', 'room', 3), name: '1302', props: { aliases: 'Тишина,Читальня' } }
const seat = {
  ...object('desk/seat 7', 'seat', 4),
  name: '7',
  room: room.id,
  booking: { category: 123, target: 7, confirmed: true },
}
const printer = { ...object('copy', 'printer', 8), props: { pages: '5' } }
const door = { ...object('door', 'door', 1), props: { connects: 'other, room-a' } }

function fixture(): Building {
  return {
    id: 'B & 1',
    name: 'Корпус',
    lat: 0,
    lon: 0,
    bearing: 0,
    objects: [entrance, room, seat, printer, door],
    types: {
      printer: {
        color: '#112233',
        icon: 'printer',
        name: 'Принтер',
        fields: ['pages:number'],
        aliases: ['Печать'],
      },
    },
    nodes: [
      { id: 'a', level: 1, x: 0, y: 0, object: entrance.id },
      { id: 'b', level: 1, x: 1, y: 0 },
      { id: 'c', level: 1, x: 3, y: 0 },
      { id: 'd', level: 2, x: 1, y: 1, object: door.id },
      { id: 'p', level: 2, x: 8, y: 1, object: printer.id },
    ],
    edges: [
      { from: 'a', to: 'b', kind: 'yard', distance: 1 },
      { from: 'a', to: 'c', kind: 'walk', distance: 3, stepFree: true },
      { from: 'c', to: 'b', kind: 'walk', distance: 2, stepFree: true },
      { from: 'b', to: 'd', kind: 'stairs', distance: 3 },
      { from: 'c', to: 'd', kind: 'lift', distance: 9, stepFree: true },
      { from: 'd', to: 'p', kind: 'walk', distance: 7, stepFree: true },
    ],
  }
}

test('directed paths distinguish yard, indoor stairs and verified step-free options', () => {
  const b = fixture()
  assert.deepEqual(
    routes(b, 'a', 'd').map((p) => [p.distance, p.modes]),
    [
      [4, ['recommended']],
      [8, ['indoor']],
      [12, ['stepFree']],
    ]
  )
  assert.deepEqual(routes(b, 'd', 'a'), [])
  assert.deepEqual(routes(b, 'd', 'p')[0].modes, ['recommended', 'indoor', 'stepFree'])
  b.edges[4].stepFree = false
  b.edges[3].stepFree = true
  assert.ok(!routes(b, 'a', 'd').some((p) => p.modes.includes('stepFree')))
})

test('step-free route disappears during a closure, even when stairs are available', () => {
  const b = fixture()
  const at = Date.parse('2026-10-01T10:00:00Z')
  b.edges[4].until = '2026-10-01T13:00:00+03:00'
  assert.equal(routes(b, 'a', 'd', at - 1).length, 2)
  assert.equal(routes(b, 'a', 'd', at).length, 3)
  b.edges[4].until = 'invalid'
  b.nodes[1].private = true
  assert.deepEqual(routes(b, 'a', 'd', at), [])
})

test('weights affect recommendations, not displayed or nearby walking distance', () => {
  const b = fixture()
  b.edges[0].weight = 10
  assert.equal(routes(b, 'a', 'd')[0].distance, 8)
  const more: Edge = { from: 'c', to: 'p', distance: 0.5, kind: 'lift' }
  b.edges.push(more)
  assert.deepEqual(
    nearby(b, entrance, [room, printer, seat]).map((v) => [v.place.id, v.distance]),
    [
      ['copy', 3.5],
      ['room-a', 4],
    ]
  )
})

test('route stops at the room door unless the seat has a verified graph endpoint', () => {
  const b = fixture()
  const result = directions(b, entrance, seat)
  assert.equal(result.end, 'door')
  assert.equal(result.paths[0].nodes.at(-1)?.id, 'd')
  b.nodes.push({ id: 's', level: 2, x: 4, y: 1, object: seat.id })
  assert.deepEqual(directions(b, entrance, seat).paths, [])
  b.edges.push({ from: 'd', to: 's', distance: 3, kind: 'walk' })
  assert.equal(directions(b, entrance, seat).end, 'exact')
  assert.equal(directions(b, entrance, seat).paths[0].distance, 7)
  b.nodes.at(-1)!.private = true
  assert.deepEqual(directions(b, entrance, seat).paths, [])
})

test('unmapped point can only fall back to a reachable node on the same level', () => {
  const b = fixture()
  b.edges.pop()
  const target = { level: 2, x: 8, y: 1 }
  const route = directions(b, entrance, target)
  assert.equal(route.end, 'nearest')
  assert.equal(route.paths[0].nodes.at(-1)?.id, 'd')
  assert.deepEqual(directions(b, entrance, { ...target, level: 3 }).paths, [])
  assert.deepEqual(nearby(b, entrance, [printer]), [])
})

test('public search supports aliases, room plus seat, typed fields and confirmed bindings only', () => {
  const b = fixture()
  assert.deepEqual(search(b, 'читальня'), [room])
  assert.deepEqual(search(b, '1302 место 7'), [seat])
  assert.deepEqual(search(b, 'ПЕЧАТЬ', 'printer', { pages: '5' }), [printer])
  assert.deepEqual(search(b, '', 'printer', { pages: '8' }), [])
  assert.deepEqual(fields(b.types.printer), [{ key: 'pages', type: 'number' }])
  assert.deepEqual(search(b, '', '@booking'), [room, seat])
  assert.equal(title(b, object('Unknown', 'future', 1)), 'Unknown')
  assert.deepEqual(search(b, '123'), [])
})

test('visibility boundaries and stable links do not expose booking metadata', () => {
  const b = fixture()
  const at = Date.parse('2026-10-01T10:00:00Z')
  const timed = { ...seat, props: { visibleUntil: '2026-10-01T10:00:00Z' } }
  assert.ok(visible(timed, at - 1))
  assert.ok(!visible(timed, at))
  assert.ok(!visible({ ...seat, x: NaN }, at))
  const origin = 'https://example.test'
  assert.equal(placeLink(origin, b, seat), 'https://example.test/p/desk%2Fseat%207?building=B+%26+1')
  const point = { level: 0, x: -3.1, y: 0 }
  const query = new URL(placeLink(origin, b, point)).search
  assert.deepEqual(readPoint(query, [0]), point)
  assert.equal(readPoint(query, [1, 2]), undefined)
  assert.equal(readPoint('?x=&level=0&y=0', [0]), undefined)
})
