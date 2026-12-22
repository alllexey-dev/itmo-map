import test from 'node:test'
import assert from 'node:assert/strict'
import type { Building, Edge, MapObject } from '../model'
import { findPlaces, indexPlaces, inspectable } from './catalog.ts'
import { directions } from './routes.ts'
import { around, byWalk, closures, duration, itinerary, untilText, variantName } from './trip.ts'

const object = (id: string, kind: string, level: number, more: Partial<MapObject> = {}): MapObject => ({
  id,
  kind,
  level,
  name: '',
  x: 0,
  y: 0,
  ...more,
})
const link = (from: string, to: string, kind: string, distance: number): Edge[] => [
  { from, to, kind, distance, stepFree: kind !== 'stairs' },
  { from: to, to: from, kind, distance, stepFree: kind !== 'stairs' },
]
const node = (id: string, level: number, x: number) => ({ id, level, x, y: 0, object: id })
const wc = (sex: string) => ({ props: { subclass: 'restroom.' + sex } })
/** A room on the first floor, everything else on the second one. */
const building: Building = {
  id: 'b',
  name: 'Корпус',
  lat: 0,
  lon: 0,
  bearing: 0,
  objects: [
    object('from', 'room', 0, { name: '101' }),
    object('to', 'room', 1, { name: '201', props: { title: 'Физика' } }),
    object('men', 'poi', 1, wc('male')),
    object('women', 'poi', 1, wc('female')),
    object('water', 'cooler', 1),
    object('seat', 'seat', 1, { room: 'to', name: '7' }),
    object('nameless', 'seat', 1, { room: 'to' }),
  ],
  types: {},
  nodes: [
    node('from', 0, 0),
    node('stairs', 1, 5),
    node('lift', 1, 40),
    node('to', 1, 10),
    node('men', 1, 12),
    node('women', 1, 30),
    node('water', 1, 20),
  ],
  edges: [
    ...link('from', 'stairs', 'stairs', 6),
    ...link('from', 'lift', 'lift', 40),
    ...link('stairs', 'to', 'walk', 5),
    ...link('lift', 'to', 'walk', 30),
    ...link('to', 'men', 'walk', 2),
    ...link('to', 'water', 'walk', 10),
    ...link('water', 'women', 'walk', 10),
  ],
}
const find = (id: string) => building.objects.find((o) => o.id === id)!

test('a route is told floor by floor with its time and the way without steps beside it', () => {
  const { paths } = directions(building, find('from'), find('to'))
  assert.deepEqual(paths.map(variantName), ['По корпусу', 'Без ступеней'])
  assert.deepEqual(
    itinerary(paths[0]).map((s) => s.text),
    ['По лестнице вверх на 2 этаж', 'К точке Б']
  )
  assert.equal(itinerary(paths[1])[0].text, 'На лифте вверх на 2 этаж')
  assert.equal(duration(paths[0]), '1 мин')
  assert.equal(duration({ ...paths[0], edges: [{ ...paths[0].edges[0], distance: 0 }] }), '')
})

test('nearby has the nearest toilet of each kind and water, in the order of need', () => {
  const places = ['women', 'water', 'men'].map(find)
  const ranked = byWalk(building, find('to'), places, Date.now())
  assert.deepEqual(
    ranked.map((n) => n.place.id),
    ['men', 'water', 'women']
  )
  assert.deepEqual(
    around(ranked).map((n) => n.place.id),
    ['men', 'women', 'water']
  )
})

test('search finds a room by its number or title, a seat without a number is not shown', () => {
  const index = indexPlaces(building)
  assert.equal(findPlaces(index, 'ауд 201')[0].id, 'to')
  assert.equal(findPlaces(index, 'физ')[0].id, 'to')
  assert.equal(findPlaces(index, 'туалет').length, 2)
  assert.ok(inspectable(find('seat')))
  assert.ok(!inspectable(find('nameless')))
})

test('a closure says until when in the words of the day', () => {
  const now = new Date(2030, 0, 1).getTime()
  const edge = (until: Date): Edge => ({
    from: 'a',
    to: 'z',
    kind: 'walk',
    distance: 1,
    until: until.toISOString(),
  })
  assert.equal(untilText(new Date(2030, 0, 6).toISOString()), 'по 5 января')
  assert.equal(untilText(new Date(2030, 0, 6, 14, 30).toISOString()), 'до 6 января, 14:30')
  const both = [edge(new Date(2030, 0, 6)), edge(new Date(2030, 0, 6)), edge(new Date(2029, 0, 1))]
  assert.deepEqual(closures(both, now), ['Проход закрыт по 5 января'])
  assert.deepEqual(closures([{ ...both[0], until: 'bad' }], now), ['Проход закрыт'])
})
