import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatUptime, heartbeatLine } from '../src/heartbeat.js'

test('formatUptime picks the two largest units', () => {
  assert.equal(formatUptime(40), '40s')
  assert.equal(formatUptime(5 * 60 + 7), '5m')
  assert.equal(formatUptime(2 * 3600 + 13 * 60), '2h 13m')
  assert.equal(formatUptime(3 * 86_400 + 4 * 3600 + 59), '3d 4h')
})

test('heartbeatLine says what Falcon is doing', () => {
  const line = heartbeatLine({
    uptimeS: 600,
    db: 'UP',
    state: 'RUNNING',
    received: 120,
    since: 20,
    lag: 0,
    lastEventAt: '2026-12-19T12:00:00.000Z',
    error: null,
    rssBytes: 80 * 1024 * 1024,
  })
  assert.equal(
    line,
    'heartbeat: up 10m · db UP · consumer RUNNING · stored 120 (+20) · lag 0 · last event 2026-12-19T12:00:00.000Z · rss 80MB',
  )
})

test('heartbeatLine shows unknowns and the error', () => {
  const line = heartbeatLine({
    uptimeS: 5, db: 'UP', state: 'ERROR', received: 0, since: 0, lag: null, lastEventAt: null, error: 'ERS 503', rssBytes: 0,
  })
  assert.match(line, /lag \? · last event none · rss 0MB · error: ERS 503$/)
})
