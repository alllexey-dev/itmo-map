import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pickEntry } from './entry.ts'

test('the map opens the named building, else the last one, else the main one', () => {
  const all = ['birzh', 'kron', 'lomo'].map((id) => ({ id }))
  assert.equal(pickEntry(all, 'lomo', 'birzh')?.id, 'lomo')
  assert.equal(pickEntry(all, 'gone', 'birzh'), undefined)
  assert.equal(pickEntry(all, null, 'birzh')?.id, 'birzh')
  assert.equal(pickEntry(all, null, 'gone')?.id, 'kron')
  assert.equal(pickEntry(all, null, null)?.id, 'kron')
  assert.equal(pickEntry([{ id: 'demo' }], null, null)?.id, 'demo')
  assert.equal(pickEntry([], null, null), undefined)
})
