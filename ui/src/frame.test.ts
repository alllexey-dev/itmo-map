import { test } from 'node:test'
import assert from 'node:assert/strict'
import { orient } from './frame.ts'

test('a point picked after camera rotation maps back to the same floor point', () => {
  for (const bearing of [0, 90, 160, -118]) {
    const pos = { x: -58, y: 12 }
    const picked = orient(orient(pos, -bearing), bearing)
    assert.ok(Math.hypot(pos.x - picked.x, pos.y - picked.y) < 1e-10)
  }
})
