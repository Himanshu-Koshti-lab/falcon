import { test } from 'node:test'
import assert from 'node:assert/strict'
import { project, toRecord } from '../src/consumer.js'

const fields = [{ name: 'swipeId' }, { name: 'cardLast4' }, { name: 'amount' }, { name: 'shop.name' }]

test('project keeps only the approved fields, nested ones too', () => {
  const data = { swipeId: '7', cardLast4: '1111', amount: 10, merchant: 'Nope', shop: { name: 'Book Nook', city: 'x' } }
  assert.deepEqual(project(data, fields), { swipeId: '7', cardLast4: '1111', amount: 10, shop: { name: 'Book Nook' } })
})

test('toRecord reads the ERS headers and the Kafka position', () => {
  const m = {
    offset: '42',
    timestamp: '1765620000000',
    value: Buffer.from('{"swipeId":"9","amount":5,"secret":"x"}'),
    headers: { 'ers-version': Buffer.from('1'), 'ers-producer': Buffer.from('eds') },
  }
  const r = toRecord(m, 2, fields)
  assert.equal(r.partition, 2)
  assert.equal(r.offset, 42)
  assert.equal(r.version, 1)
  assert.equal(r.producer, 'eds')
  assert.equal(r.malformed, false)
  assert.deepEqual(r.data, { swipeId: '9', amount: 5 })
})

test('toRecord marks a record that is not a JSON object as malformed', () => {
  for (const value of ['{broken', '[1,2]', '"text"']) {
    const r = toRecord({ offset: '1', value: Buffer.from(value) }, 0, fields)
    assert.equal(r.malformed, true)
    assert.equal(r.data, null)
    assert.equal(r.producer, null)
  }
})
