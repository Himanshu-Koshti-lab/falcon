import { test } from 'node:test'
import assert from 'node:assert/strict'
import { batchHandler, project, toRecord } from '../src/consumer.js'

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

/** A batch as KafkaJS hands it to eachBatch: offsets from..to on one partition. */
function fakeBatch(from, to, partition = 0) {
  const messages = []
  for (let o = from; o <= to; o++) messages.push({ offset: String(o), value: Buffer.from(JSON.stringify({ swipeId: String(o) })), headers: {} })
  return { topic: 'card-swipes-approved', partition, messages, lastOffset: () => String(to) }
}
const control = { heartbeat: async () => {}, isRunning: () => true, isStale: () => false }

test('a stored batch is resolved and committed, so the next fetch starts after it', async () => {
  const calls = []
  const handle = batchHandler({
    fields,
    save: async (records) => records.length,
    commit: async (offsets) => calls.push(['commit', offsets]),
  })
  await handle({ batch: fakeBatch(100, 104), resolveOffset: (o) => calls.push(['resolve', o]), ...control })
  assert.deepEqual(calls, [
    ['resolve', '104'],
    ['commit', [{ topic: 'card-swipes-approved', partition: 0, offset: '105' }]],
  ])
})

test('a batch that could not be stored is neither resolved nor committed', async () => {
  const calls = []
  const handle = batchHandler({ fields, save: async () => false, commit: async () => calls.push('commit') })
  await handle({ batch: fakeBatch(0, 9), resolveOffset: () => calls.push('resolve'), ...control })
  assert.deepEqual(calls, [])
})

test('the consumer moves through the topic instead of re-reading its first batch', async () => {
  // KafkaJS fetches from the last resolved offset (set from the committed one on assignment). Before the fix the
  // handler only committed, so every fetch returned the same batch and nothing new was ever stored.
  let position = 0
  const stored = new Set()
  const handle = batchHandler({
    fields,
    save: async (records) => records.filter((r) => !stored.has(r.offset) && stored.add(r.offset)).length,
    commit: async () => {},
  })
  for (let fetch = 0; fetch < 3; fetch++) {
    await handle({ batch: fakeBatch(position, position + 9), resolveOffset: (o) => (position = Number(o) + 1), ...control })
  }
  assert.equal(position, 30)
  assert.equal(stored.size, 30)
})
