import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mask, maskRecord } from '../src/mask.js'

test('card numbers keep the last 4 digits', () => {
  assert.equal(mask('4111111111111111'), '•••• 1111')
  assert.equal(mask('4111 1111 1111 1234'), '•••• 1234')
  assert.equal(mask('123'), '••••')
})

test('names keep the initials', () => {
  assert.equal(mask('Asha Verma'), 'A. V. •••')
  assert.equal(mask(''), '•••')
  assert.equal(mask(null), null)
})

test('only fields marked sensitive are masked', () => {
  const fields = [
    { name: 'cardNumber', sensitive: true },
    { name: 'merchant', sensitive: false },
  ]
  const r = maskRecord({ offset: 1, data: { cardNumber: '4111111111111111', merchant: 'Cafe Mocha' } }, fields)
  assert.deepEqual(r.data, { cardNumber: '•••• 1111', merchant: 'Cafe Mocha' })
  assert.equal(maskRecord({ data: null, malformed: true }, fields).data, null)
})
