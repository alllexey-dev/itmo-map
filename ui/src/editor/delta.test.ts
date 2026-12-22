import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Building, MapObject } from '../model'
import { expand, since } from './delta.ts'

const desk = (id: string): MapObject => ({ id, kind: 'desk', level: 1, name: id, x: 0, y: 0 })
const base: Building = {
  id: 'b',
  name: 'Корпус',
  lat: 0,
  lon: 0,
  bearing: 0,
  objects: ['a', 'b', 'c', 'd'].map(desk),
  types: {},
  nodes: [{ id: 'n', level: 1, x: 0, y: 0 }],
  edges: [],
}
const wire = <T>(v: T): T => JSON.parse(JSON.stringify(v))

test('an untouched plan is sent as one run', () => {
  const d = since(base, { ...base })
  assert.deepEqual([d.objects, d.nodes, d.edges], [[[0, 4]], [[0, 1]], []])
})

test('an edited plan sends the edit and comes back the same, sharing the rest', () => {
  const [a, b, c, d] = base.objects
  const edited = { ...base, name: 'Новый', objects: [d, a, { ...b, name: 'B' }, c, desk('new')], nodes: [] }
  const delta = wire(since(base, edited))
  assert.deepEqual(delta.objects, [[3, 1], [0, 1], { ...b, name: 'B' }, [2, 1], desk('new')])
  const back = expand(base, delta)
  assert.deepEqual(back, edited)
  assert.equal(back.objects[1], a)
})
