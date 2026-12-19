import { config } from './config.js'
import { consumer } from './consumer.js'
import { pool } from './db.js'

/** "3d 4h", "2h 13m", "5m", "40s": how long the process has been up. */
export function formatUptime(seconds) {
  const s = Math.floor(seconds)
  const d = Math.floor(s / 86_400)
  const h = Math.floor((s % 86_400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (d) return `${d}d ${h}h`
  if (h) return `${h}h ${m}m`
  if (m) return `${m}m`
  return `${s}s`
}

/** One log line saying Falcon is alive and what it is doing. */
export function heartbeatLine({ uptimeS, db, state, received, since, lag, lastEventAt, error, rssBytes }) {
  const parts = [
    `up ${formatUptime(uptimeS)}`,
    `db ${db}`,
    `consumer ${state}`,
    `stored ${received} (+${since})`,
    `lag ${lag ?? '?'}`,
    `last event ${lastEventAt ?? 'none'}`,
    `rss ${Math.round(rssBytes / 1024 / 1024)}MB`,
  ]
  if (error) parts.push(`error: ${error}`)
  return `heartbeat: ${parts.join(' · ')}`
}

let timer = null
let lastReceived = 0

async function beat() {
  let db = 'UP'
  try {
    await pool.query('SELECT 1')
  } catch (e) {
    db = `DOWN (${e.message})`
  }
  console.log(
    heartbeatLine({
      uptimeS: process.uptime(),
      db,
      state: consumer.state,
      received: consumer.received,
      since: consumer.received - lastReceived,
      lag: consumer.lag,
      lastEventAt: consumer.lastEventAt,
      error: consumer.state === 'ERROR' ? consumer.error : null,
      rssBytes: process.memoryUsage().rss,
    }),
  )
  lastReceived = consumer.received
}

/** Logs a heartbeat every FALCON_HEARTBEAT_MS (5 min by default; 0 turns it off). */
export function startHeartbeat() {
  if (!config.heartbeatMs || timer) return
  timer = setInterval(() => beat().catch((e) => console.error(`heartbeat: ${e.message}`)), config.heartbeatMs)
  timer.unref()
}

export function stopHeartbeat() {
  clearInterval(timer)
  timer = null
}
