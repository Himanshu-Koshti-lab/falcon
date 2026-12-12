import { config } from './config.js'
import { saveEvents } from './db.js'
import { maskRecord } from './mask.js'

/**
 * Reads card-swipe events through ERS, never from Kafka directly: ERS checks the access key, keeps the consumer
 * group (ers.falcon.<id>) and hands out only the fields the registration was approved for.
 *
 * One loop: GET /api/v1/events (ERS waits up to pollWaitMs for new ones) → mask → store → again.
 * ERS commits what it hands out, so a batch is lost if storing it fails; the error shows in /api/status.
 */
export const consumer = {
  state: config.ersKey ? 'STARTING' : 'NO_KEY', // NO_KEY | STARTING | RUNNING | PAUSED | ERROR
  registration: null, // GET /api/v1/registration: app, event, topic, version, fields
  received: 0, // stored since this process started
  lastPollAt: null,
  lastEventAt: null,
  error: null,
  errorAt: null,
}

let paused = false
let stopped = false

async function ers(path) {
  const res = await fetch(`${config.ersUrl}${path}`, {
    headers: { Authorization: `Bearer ${config.ersKey}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(config.pollWaitMs + 15_000),
  })
  const body = await res.text()
  if (!res.ok) {
    let message = body
    try {
      message = JSON.parse(body).message ?? body
    } catch {
      // not JSON: keep the text
    }
    const hint = {
      401: 'ERS does not accept the key (unknown, replaced or revoked): issue a new one in ERS and update ERS_KEY',
      403: 'this key is not a CONSUMER registration',
      503: "ERS's consumer for this registration is not running yet (just approved, or Kafka is down)",
    }[res.status]
    throw new Error(`ERS ${res.status}${hint ? `: ${hint}` : ''}${message ? ` (${message.slice(0, 200)})` : ''}`)
  }
  return JSON.parse(body)
}

function fail(e) {
  consumer.state = 'ERROR'
  consumer.error = e.cause?.code ? `${e.message} (${e.cause.code} at ${config.ersUrl})` : e.message
  consumer.errorAt = new Date().toISOString()
  console.error(`consumer: ${consumer.error}`)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function loop() {
  while (!stopped) {
    if (paused) {
      await sleep(500)
      continue
    }
    try {
      if (!consumer.registration) {
        consumer.registration = await ers('/api/v1/registration')
        console.log(`consumer: registration ${consumer.registration.registration} for ${consumer.registration.event} v${consumer.registration.version} (${consumer.registration.fields.length} fields)`)
      }
      const batch = await ers(`/api/v1/events?max=${config.pollMax}&waitMs=${config.pollWaitMs}`)
      consumer.lastPollAt = new Date().toISOString()
      // Paused while the call waited: ERS already handed these out, so they are stored all the same.
      const fields = consumer.registration.fields
      const records = config.maskSensitive ? batch.records.map((r) => maskRecord(r, fields)) : batch.records
      const added = await saveEvents(batch.event, records)
      consumer.received += added
      if (added > 0) consumer.lastEventAt = consumer.lastPollAt
      if (!paused) consumer.state = 'RUNNING'
      consumer.error = null
    } catch (e) {
      fail(e)
      // A 401/403 may mean the registration changed: read it again next time.
      if (/^ERS 40[13]/.test(e.message)) consumer.registration = null
      await sleep(config.retryMs)
    }
  }
}

export function startConsumer() {
  if (!config.ersKey) {
    console.warn('consumer: ERS_KEY is not set, so nothing is read. Register Falcon in ERS (docs/ers-registration.md).')
    return
  }
  loop()
}

export function stopConsumer() {
  stopped = true
}

export function setPaused(value) {
  if (!config.ersKey) return false
  paused = value
  consumer.state = value ? 'PAUSED' : 'STARTING'
  return true
}
