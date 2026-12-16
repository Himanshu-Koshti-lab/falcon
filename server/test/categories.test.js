import { test } from 'node:test'
import assert from 'node:assert/strict'
import { categoryOf, monthKeys, summarize } from '../src/categories.js'

test('categoryOf names the MCCs EDS generates', () => {
  assert.equal(categoryOf('5411'), 'Grocery')
  assert.equal(categoryOf('5541'), 'Fuel')
  assert.equal(categoryOf('5814'), 'Dining')
  assert.equal(categoryOf('5812'), 'Dining')
  assert.equal(categoryOf('5912'), 'Health')
  assert.equal(categoryOf('5942'), 'Shopping')
  assert.equal(categoryOf('4112'), 'Travel')
  assert.equal(categoryOf('5732'), 'Electronics')
  assert.equal(categoryOf('7832'), 'Entertainment')
  assert.equal(categoryOf('5651'), 'Apparel')
})

test('categoryOf: airline range, unknown, malformed and missing codes', () => {
  assert.equal(categoryOf('3005'), 'Travel')
  assert.equal(categoryOf(' 5411 '), 'Grocery')
  assert.equal(categoryOf('1520'), 'Other')
  assert.equal(categoryOf('54x1'), 'Other')
  assert.equal(categoryOf(null), 'Uncategorized')
  assert.equal(categoryOf(''), 'Uncategorized')
})

test('monthKeys counts back across a year end', () => {
  assert.deepEqual(monthKeys(3, new Date(Date.UTC(2027, 0, 15))), ['2026-11', '2026-12', '2027-01'])
})

test('summarize fills empty months, groups by category, sums only the main currency', () => {
  const now = new Date(Date.UTC(2026, 11, 15))
  const rows = [
    { month: '2026-12', mcc: '5411', currency: 'INR', n: 3, amount: '300.50' },
    { month: '2026-12', mcc: '5422', currency: 'INR', n: 1, amount: '100' },
    { month: '2026-12', mcc: '5541', currency: 'USD', n: 1, amount: '20' },
    { month: '2026-10', mcc: null, currency: 'INR', n: 2, amount: null },
    { month: '2025-01', mcc: '5411', currency: 'INR', n: 9, amount: '9' }, // outside the range
  ]
  const s = summarize(rows, 3, now)
  assert.equal(s.currency, 'INR')
  assert.deepEqual(s.monthly.map((m) => [m.month, m.count, m.amount]), [
    ['2026-10', 2, 0],
    ['2026-11', 0, 0],
    ['2026-12', 5, 400.5],
  ])
  assert.deepEqual(s.monthly[2].categories, { Grocery: { count: 4, amount: 400.5 }, Fuel: { count: 1, amount: 0 } })
  assert.deepEqual(s.categories.map((c) => [c.name, c.count, c.amount]), [
    ['Grocery', 4, 400.5],
    ['Uncategorized', 2, 0],
    ['Fuel', 1, 0],
  ])
})

test('summarize with no rows', () => {
  const s = summarize([], 6, new Date(Date.UTC(2026, 11, 15)))
  assert.equal(s.currency, null)
  assert.equal(s.monthly.length, 6)
  assert.deepEqual(s.categories, [])
})
