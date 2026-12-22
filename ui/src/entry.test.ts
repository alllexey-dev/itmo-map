import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ordered, pickEntry } from './entry.ts'

const all = ordered([
  { id: 'birzh', name: 'Биржевая' },
  { id: 'peso', name: 'Песочная' },
  { id: 'gast', name: 'Гастелло' },
  { id: 'kron', name: 'Кронверкский' },
  { id: 'lomo', name: 'Ломоносова' },
])

test('the leading buildings come first, the rest by name', () => {
  assert.deepEqual(
    all.map((b) => b.id),
    ['kron', 'lomo', 'birzh', 'gast', 'peso']
  )
})

test('the map opens the named building, else the last one, else the first', () => {
  assert.equal(pickEntry(all, 'lomo', 'birzh')?.id, 'lomo')
  assert.equal(pickEntry(all, 'gone', 'birzh'), undefined)
  assert.equal(pickEntry(all, null, 'birzh')?.id, 'birzh')
  assert.equal(pickEntry(all, null, 'gone')?.id, 'kron')
  assert.equal(pickEntry(all, null, null)?.id, 'kron')
  assert.equal(pickEntry([], null, null), undefined)
})
