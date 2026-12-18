import { Kafka, logLevel } from 'kafkajs'
import { config } from './config.js'
import { saveEvents } from './db.js'
import { maskRecord } from './mask.js'

/**
 * Reads the approved swipes straight from Kafka. ERS decides whether Falcon may, and where.
 *
 * - ERS: GET /api/v1/registration with ERS_KEY at start-up and every registrationCheckMs. It must be a DIRECT
 *   CONSUMER registration; it names the bootstrap servers, the topic, the consumer group and the fields Falcon was
 *   approved for. 401 (revoked, key replaced) → the Kafka consumer stops. ERS is never asked per event.
 * - Kafka: a KafkaJS consumer in the group ERS named. Each batch is cut down to the approved fields, sensitive ones
 *   masked, stored, and only then committed. If the database is down the same batch is retried (1 s doubling to
 *   30 s) without committing, so nothing is lost; Kafka keeps the records meanwhile. A record delivered twice (a
 *   crash between store and commit, or EDS sending again) is stored once: the events table is unique on its Kafka
 *   position and on swipeId.
 */
export const consumer = {
  state: config.ersKey ? 'STARTING' : 'NO_KEY', // NO_KEY | STARTING | RUNNING | PAUSED | WAITING_DB | REVOKED | ERROR
  registration: null, // GET /api/v1/registration
  received: 0, // stored since this process started
  lastCheckAt: null, // last answer from ERS
  lastEventAt: null,
  lag: null, // records on the topic the group has not committed yet
  error: null,
  errorAt: null,
}

let kafka = null
let reader = null // the running KafkaJS consumer
let readerKey = '' // what it was started with: restart when the registration changes
let paused = false
let stopped = false

async function ers(path) {
  const res = await fetch(`${config.ersUrl}${path}`, {
    headers: { Authorization: `Bearer ${config.ersKey}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  })
  const body = await res.text()
  if (!res.ok) {
    let message = body
    try {
      message = JSON.parse(body).message ?? body
    } catch {
      // not JSON: keep the text
    }
    const err = new Error(`ERS ${res.status}${message ? `: ${String(message).slice(0, 200)}` : ''}`)
    err.status = res.status
    throw err
  }
  return JSON.parse(body)
}

function fail(message) {
  consumer.state = 'ERROR'
  consumer.error = message
  consumer.errorAt = new Date().toISOString()
  console.error(`consumer: ${message}`)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Only the fields the registration allows (top level, or a.b for nested ones). */
export function project(data, fields) {
  const out = {}
  for (const { name } of fields) {
    let v = data
    for (const part of name.split('.')) v = v != null && typeof v === 'object' ? v[part] : undefined
    if (v === undefined) continue
    const parts = name.split('.')
    let cur = out
    for (const part of parts.slice(0, -1)) cur = cur[part] ??= {}
    cur[parts.at(-1)] = v
  }
  return out
}

/** A Kafka message as Falcon stores it: ERS headers, position, and the approved fields of a JSON object. */
export function toRecord(message, partition, fields) {
  const header = (name) => message.headers?.[name]?.toString()
  let data = null
  let malformed = false
  try {
    const parsed = JSON.parse(message.value?.toString() ?? '')
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = project(parsed, fields)
    else malformed = true
  } catch {
    malformed = true
  }
  const version = Number.parseInt(header('ers-version') ?? '', 10)
  return {
    partition,
    offset: Number(message.offset),
    timestamp: message.timestamp ? new Date(Number(message.timestamp)).toISOString() : null,
    version: Number.isFinite(version) ? version : null,
    producer: header('ers-producer') ?? null,
    malformed,
    data,
  }
}

/** Stores a batch, retrying while the database is down; false when the consumer stopped meanwhile. */
async function store(event, records, { heartbeat, isRunning, isStale }) {
  let delay = 1000
  for (;;) {
    try {
      const added = await saveEvents(event, records)
      if (consumer.state === 'WAITING_DB') {
        console.log('consumer: the database is back')
        consumer.state = paused ? 'PAUSED' : 'RUNNING'
        consumer.error = null
      }
      return added
    } catch (e) {
      if (consumer.state !== 'WAITING_DB') console.error(`consumer: cannot store, retrying until the database is back: ${e.message}`)
      consumer.state = 'WAITING_DB'
      consumer.error = `database: ${e.message}`
      consumer.errorAt = new Date().toISOString()
      await sleep(delay)
      delay = Math.min(delay * 2, 30_000)
      if (!isRunning() || isStale()) return false
      await heartbeat().catch(() => {})
    }
  }
}

/**
 * The eachBatch handler: cut the batch down to the approved fields, store it, then mark it processed and commit it.
 *
 * `resolveOffset` matters: with eachBatchAutoResolve off, KafkaJS fetches the next batch from the last *resolved*
 * offset, which is set only when partitions are assigned. Committing alone moves the group's offset in Kafka but not
 * the consumer's own position, so without it the same batch is fetched again and again (each re-read stored as
 * duplicates, i.e. nothing) until the next rebalance: Falcon looks stuck while using a full CPU.
 */
export function batchHandler({ fields, save, commit, onStored = () => {} }) {
  return async ({ batch, resolveOffset, heartbeat, isRunning, isStale }) => {
    if (batch.messages.length === 0) return
    const raw = batch.messages.map((m) => toRecord(m, batch.partition, fields))
    const records = config.maskSensitive ? raw.map((r) => maskRecord(r, fields)) : raw
    const added = await save(records, { heartbeat, isRunning, isStale })
    if (added === false) return
    // Stored: the consumer moves on, and Kafka may forget them for this group.
    const last = batch.lastOffset()
    resolveOffset(last)
    await commit([{ topic: batch.topic, partition: batch.partition, offset: String(Number(last) + 1) }])
    onStored(added)
  }
}

async function startReader(reg) {
  const brokers = (config.kafkaBrokers || reg.bootstrapServers || '').split(',').map((s) => s.trim()).filter(Boolean)
  if (brokers.length === 0) throw new Error('ERS gave no bootstrapServers and FALCON_KAFKA_BROKERS is not set')
  kafka = new Kafka({ clientId: `falcon-${reg.app}`, brokers, logLevel: logLevel.WARN })
  const c = kafka.consumer({ groupId: reg.consumerGroup, sessionTimeout: 45_000, heartbeatInterval: 3000 })
  await c.connect()
  // A new group starts at the beginning of the topic: everything published since the chain started.
  await c.subscribe({ topic: reg.topic, fromBeginning: true })
  const fields = reg.fields
  await c.run({
    autoCommit: false,
    eachBatchAutoResolve: false,
    eachBatch: batchHandler({
      fields,
      save: (records, control) => store(reg.event, records, control),
      commit: (offsets) => c.commitOffsets(offsets),
      onStored: (added) => {
        consumer.received += added
        if (added > 0) consumer.lastEventAt = new Date().toISOString()
      },
    }),
  })
  if (paused) c.pause([{ topic: reg.topic }])
  reader = c
  console.log(`consumer: reading ${reg.topic} in group ${reg.consumerGroup} from ${brokers.join(',')} (${fields.length} fields)`)
}

async function stopReader() {
  const c = reader
  reader = null
  readerKey = ''
  if (c) await c.disconnect().catch(() => {})
}

/** One check-in with ERS: start, keep, restart or stop the Kafka consumer. */
async function check() {
  let reg
  try {
    reg = await ers('/api/v1/registration')
  } catch (e) {
    if (e.status === 401 || e.status === 403) {
      if (reader) console.warn('consumer: ERS refused the key: stopping')
      await stopReader()
      consumer.registration = null
      consumer.state = 'REVOKED'
      consumer.error = 'ERS does not accept the key (revoked, replaced or unknown): Falcon reads nothing until it has a new approved registration'
      consumer.errorAt = new Date().toISOString()
      return
    }
    // ERS down: keep reading with the last approval; an approval is not withdrawn because ERS restarts.
    consumer.error = `ERS unreachable at ${config.ersUrl}: ${e.cause?.code ?? e.message}`
    consumer.errorAt = new Date().toISOString()
    if (!reader) consumer.state = 'ERROR'
    return
  }
  consumer.lastCheckAt = new Date().toISOString()
  if (reg.direction !== 'CONSUMER' || reg.delivery !== 'DIRECT') {
    await stopReader()
    consumer.registration = reg
    return fail(`The ERS key belongs to a ${reg.delivery} ${reg.direction} registration: Falcon needs a DIRECT CONSUMER one`)
  }
  consumer.registration = reg
  const key = JSON.stringify([reg.registration, reg.topic, reg.consumerGroup, reg.bootstrapServers, reg.fields])
  if (reader && key !== readerKey) {
    console.log('consumer: the registration changed: restarting the Kafka consumer')
    await stopReader()
  }
  if (!reader) {
    try {
      await startReader(reg)
      readerKey = key
      consumer.state = paused ? 'PAUSED' : 'RUNNING'
      consumer.error = null
    } catch (e) {
      await stopReader()
      return fail(`Kafka: ${e.message}`)
    }
  } else if (consumer.state === 'ERROR') {
    consumer.state = paused ? 'PAUSED' : 'RUNNING'
    consumer.error = null
  }
}

/** Lag of Falcon's group: what is on the topic minus what the group committed. */
async function measureLag() {
  const reg = consumer.registration
  if (!kafka || !reader || !reg?.consumerGroup) return
  const admin = kafka.admin()
  try {
    await admin.connect()
    const [ends, [committed]] = await Promise.all([
      admin.fetchTopicOffsets(reg.topic),
      admin.fetchOffsets({ groupId: reg.consumerGroup, topics: [reg.topic] }),
    ])
    const done = new Map(committed.partitions.map((p) => [p.partition, Number(p.offset)]))
    consumer.lag = ends.reduce((sum, p) => sum + Math.max(0, Number(p.high) - Math.max(0, done.get(p.partition) ?? 0)), 0)
  } catch {
    // Lag is informational; the next round tries again.
  } finally {
    await admin.disconnect().catch(() => {})
  }
}

async function loop() {
  let lastCheck = 0
  while (!stopped) {
    if (Date.now() - lastCheck >= (reader ? config.registrationCheckMs : config.retryMs)) {
      lastCheck = Date.now()
      await check()
    }
    await measureLag()
    await sleep(3000)
  }
}

export function startConsumer() {
  if (!config.ersKey) {
    console.warn('consumer: ERS_KEY is not set, so nothing is read. Register Falcon in ERS (docs/ers-registration.md).')
    return
  }
  loop()
}

export async function stopConsumer() {
  stopped = true
  await stopReader()
}

export function setPaused(value) {
  if (!config.ersKey) return false
  paused = value
  const topic = consumer.registration?.topic
  if (reader && topic) {
    if (value) reader.pause([{ topic }])
    else reader.resume([{ topic }])
  }
  if (consumer.state === 'RUNNING' || consumer.state === 'PAUSED' || consumer.state === 'STARTING') {
    consumer.state = value ? 'PAUSED' : reader ? 'RUNNING' : 'STARTING'
  }
  return true
}
