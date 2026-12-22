import test from 'node:test'
import assert from 'node:assert/strict'
import type { MapObject, Point } from '../model'
import { around, hold, projects } from './layout.ts'
import { isOtherSide, removeWall, wallOutlines, wallSides } from './walls.ts'

/** `at` is written as in SVG: '0,0 4,0'. */
const wall = (id: string, at: string, h?: number): MapObject => {
  const polygon = at.split(' ').map((p) => {
    const [x, y] = p.split(',').map(Number)
    return { x, y }
  })
  const [a, b] = [polygon[0], polygon.at(-1)!]
  return { id, kind: 'wall', level: 0, name: '', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, polygon, h }
}
/** The importer cuts a closed outline into edges with exact shared ends. */
const imported = (id: string, ring: string) =>
  ring.split(' ').map((p, i, all) => wall(id + i, p + ' ' + all[(i + 1) % all.length]))
const door = (x: number, y: number, w = 0.9, angle = 0): MapObject => ({
  id: 'door' + x,
  kind: 'door',
  level: 0,
  name: '',
  x,
  y,
  w,
  angle,
})
const area = (r: Point[]) => r.slice(1).reduce((sum, b, i) => sum + (r[i].x * b.y - b.x * r[i].y) / 2, 0)
const total = (rings: Point[][]) => rings.reduce((sum, r) => sum + area(r), 0)
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`)
// Clockwise on the screen (y down): the wall is on the left hand, (-dy, dx) looks out of it.
const bar = '0,0 0,0.1 5,0.1 5,0'

test('sides of an imported wall make one closed outline with openings for its doors', () => {
  const [ring, ...rest] = wallOutlines(imported('i', bar))
  assert.equal(rest.length, 0)
  assert.deepEqual(ring[0], ring.at(-1))
  near(Math.abs(area(ring)), 0.5)
  const open = wallOutlines([...imported('i', bar), door(2, 0)])
  assert.equal(open.length, 2)
  near(Math.abs(total(open)), 0.41)
})

test('an outline with a hole keeps the hole for the nonzero fill', () => {
  const outer = '0,0 0,4 4,4 4,0'
  const inner = '0.1,0.1 3.9,0.1 3.9,3.9 0.1,3.9'
  const rings = wallOutlines([...imported('o', outer), ...imported('h', inner)])
  assert.equal(rings.length, 2)
  near(Math.abs(total(rings)), 16 - 3.8 * 3.8)
})

test('a drawn line gets its own thickness, a side without its outline a thin one', () => {
  near(Math.abs(total(wallOutlines([wall('l', '0,0 4,0', 0.2)]))), 0.8)
  near(Math.abs(total(wallOutlines([wall('l', '0,0 4,0')]))), 0.4)
  assert.deepEqual(wallOutlines([wall('dot', '1,1 1,1', 0.1)]), [])
})

test('four drawn walls of a room meet in square corners, whatever way each was drawn', () => {
  const t = 0.2
  const room = [
    wall('n', '0,0 4,0', t),
    wall('e', '4,3 4,0', t),
    wall('s', '4,3 0,3', t),
    wall('w', '0,0 0,3', t),
  ]
  const rings = wallOutlines(room)
  assert.equal(rings.length, 2)
  near(Math.abs(total(rings)), 4.2 * 3.2 - 3.8 * 2.8)
  // A door leaves the ring open: one outline goes round it.
  const open = wallOutlines([...room, door(2, 0, 1)])
  assert.equal(open.length, 1)
  near(Math.abs(total(open)), 4.2 * 3.2 - 3.8 * 2.8 - 0.2)
})

test('a third wall in a corner reaches over it, so the junction has no notch', () => {
  const t = 0.2
  const rings = wallOutlines([wall('a', '0,0 2,0', t), wall('b', '2,0 4,0', t), wall('c', '2,0 2,2', t)])
  assert.equal(rings.length, 3)
  assert.ok(rings.every((r) => Math.sign(area(r)) === Math.sign(area(rings[0]))))
  assert.ok(rings.every((r) => Math.max(...r.map((p) => p.x)) >= 2.1 - 1e-9))
})

test('taking an imported wall away takes both of its sides and leaves a flat end', () => {
  const sides = imported('i', '0,0 0,0.1 2,0.1 5,0.1 5,0')
  const [, near1, , , far] = sides
  assert.ok(isOtherSide(near1, { ...far, polygon: [near1.polygon![1], near1.polygon![0]] }))
  const edits = removeWall(sides, near1, () => 'piece')
  assert.ok(edits.includes(near1.id))
  const changed = new Map(edits.flatMap((e) => (typeof e === 'string' ? [] : [[e.id, e] as const])))
  const gone = new Set(edits.filter((e) => typeof e === 'string'))
  const left = [
    ...sides.filter((o) => !gone.has(o.id)).map((o) => changed.get(o.id) ?? o),
    ...[...changed.values()].filter((o) => o.id === 'piece'),
  ]
  near(Math.abs(total(wallOutlines(left))), 0.3)
  // A drawn wall goes alone.
  const line = wall('l', '0,0 5,0', 0.1)
  assert.deepEqual(
    removeWall([...sides, line], line, () => 'x'),
    ['l']
  )
})

test('only the sides that look at the camera are drawn, the near ones last', () => {
  const rings = wallOutlines([wall('a', '-3,2 3,2', 0.2), wall('b', '-3,6 3,6', 0.2)])
  const half = { left: 1000, right: 1000, top: 1000, bottom: 1000 }
  const sides = wallSides(rings, { x: 0, y: 0, scale: 20 }, 0.05, half)
  const all = sides.map((s) => s.d).join('')
  // The lower wall is behind the upper one from the camera in the middle: it is drawn first.
  assert.ok(all.includes('118.0') && all.indexOf('118.0') < all.indexOf('38.0'))
  assert.ok(!all.includes('42.0'))
  assert.deepEqual(wallSides(rings, { x: 0, y: 500, scale: 20 }, 0.05, half), [])
})

test('a room is shown with its neighbours, a small floor whole', () => {
  const room = { x: 5, y: 5, w: 6, h: 6 }
  assert.deepEqual(around(room, { x: 50, y: 40, w: 100, h: 80 }, 44, 30), { x: 5, y: 5, w: 44, h: 30 })
  assert.deepEqual(around(room, { x: 8, y: 6, w: 16, h: 12 }, 44, 30), { x: 8, y: 6, w: 16, h: 12 })
  assert.deepEqual(around({ ...room, w: 60 }, { x: 50, y: 6, w: 100, h: 12 }, 44, 30), {
    x: 5,
    y: 6,
    w: 60,
    h: 12,
  })
})

test('a panel that moves the middle of the window does not move the plan', () => {
  const at = { x: 600, y: 400 },
    center = { x: 790, y: 380 },
    value = { x: 12, y: -7, scale: 3.5 },
    room = { x: 31, y: 4 }
  const before = projects(value, room, at),
    after = projects(hold({ value, at }, center), room, center)
  assert.ok(Math.abs(before.x - after.x) < 1e-9 && Math.abs(before.y - after.y) < 1e-9)
})
