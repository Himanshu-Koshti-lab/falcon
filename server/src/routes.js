import { readFileSync } from 'node:fs'
import express, { Router } from 'express'
import { config } from './config.js'
import { consumer, setPaused } from './consumer.js'
import { pool } from './db.js'
import { HttpError, authApi, guard } from './auth.js'
import { categoryOf, summarize } from './categories.js'

// The release version, from package.json (npm_package_version only exists when started through npm).
const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version

export const api = Router()

// Sign-in and roles (auth.js): every /api call passes the guard; /api/auth and /api/users are its own routes.
api.use(express.json({ limit: '16kb' }))
api.use(guard)
api.use(authApi)

const WINDOWS = { 15: 1, 60: 1, 360: 5, 1440: 15 } // window minutes → bucket minutes

api.get('/status', async (_req, res) => {
  let database = { ok: true, error: null }
  try {
    await pool.query('SELECT 1')
  } catch (e) {
    database = { ok: false, error: e.message }
  }
  const r = consumer.registration
  res.json({
    version: VERSION,
    ers: {
      url: config.ersUrl,
      keyConfigured: Boolean(config.ersKey),
      registration: r && {
        id: r.registration,
        app: r.app,
        event: r.event,
        topic: r.topic,
        version: r.version,
        direction: r.direction,
        delivery: r.delivery,
        consumerGroup: r.consumerGroup,
        bootstrapServers: config.kafkaBrokers || r.bootstrapServers,
        fields: r.fields,
      },
    },
    consumer: {
      state: consumer.state,
      received: consumer.received,
      lastCheckAt: consumer.lastCheckAt,
      lag: consumer.lag,
      lastEventAt: consumer.lastEventAt,
      error: consumer.error,
      errorAt: consumer.errorAt,
      masking: config.maskSensitive,
    },
    database,
  })
})

api.post('/consumer/pause', (_req, res) => {
  if (!setPaused(true)) return res.status(409).json({ message: 'No ERS key: the consumer is not running' })
  res.json({ state: consumer.state })
})

api.post('/consumer/resume', (_req, res) => {
  if (!setPaused(false)) return res.status(409).json({ message: 'No ERS key: the consumer is not running' })
  res.json({ state: consumer.state })
})

api.get('/stats', async (req, res) => {
  const minutes = Number(req.query.minutes ?? 60)
  const bucket = WINDOWS[minutes]
  if (!bucket) return res.status(400).json({ message: `minutes must be one of ${Object.keys(WINDOWS).join(', ')}` })
  // Only the event Falcon is registered for now: rows from an earlier registration stay, but are not mixed in.
  const event = consumer.registration?.event ?? null
  const since = `now() - make_interval(mins => ${minutes}) AND ($2::text IS NULL OR event = $2)`
  const ev = [event]
  const [totals, timeline, merchants, currencies, producers] = await Promise.all([
    pool.query(`SELECT count(*) AS total, count(*) FILTER (WHERE malformed) AS malformed,
                       count(DISTINCT coalesce(data->>'cardLast4', right(data->>'cardNumber', 4))) AS cards,
                       max(received_at) AS last_at
                FROM events WHERE received_at > ${since.replaceAll('$2', '$1')}`, ev),
    pool.query(
      `SELECT to_timestamp(floor(extract(epoch FROM received_at) / ($1 * 60)) * $1 * 60) AS at, count(*) AS n
       FROM events WHERE received_at > ${since} GROUP BY 1 ORDER BY 1`,
      [bucket, event],
    ),
    pool.query(`SELECT data->>'merchant' AS name, count(*) AS n FROM events
                WHERE received_at > ${since.replaceAll('$2', '$1')} AND data ? 'merchant' GROUP BY 1 ORDER BY n DESC, name LIMIT 8`, ev),
    pool.query(`SELECT data->>'currency' AS currency, count(*) AS n,
                       sum(CASE WHEN jsonb_typeof(data->'amount') = 'number' THEN (data->>'amount')::numeric END) AS amount
                FROM events WHERE received_at > ${since.replaceAll('$2', '$1')} AND data ? 'amount' GROUP BY 1 ORDER BY n DESC LIMIT 6`, ev),
    pool.query(`SELECT coalesce(producer, '(not via ERS)') AS name, count(*) AS n FROM events
                WHERE received_at > ${since.replaceAll('$2', '$1')} GROUP BY 1 ORDER BY n DESC LIMIT 6`, ev),
  ])
  const t = totals.rows[0]
  // Every bucket of the window, empty ones included, so the chart has no gaps.
  const counts = new Map(timeline.rows.map((r) => [new Date(r.at).getTime(), r.n]))
  const step = bucket * 60_000
  const end = Math.floor(Date.now() / step) * step
  const buckets = []
  for (let at = end - (minutes / bucket - 1) * step; at <= end; at += step) {
    buckets.push({ at: new Date(at).toISOString(), count: counts.get(at) ?? 0 })
  }
  res.json({
    minutes,
    bucketMinutes: bucket,
    total: t.total,
    malformed: t.malformed,
    cards: t.cards,
    lastAt: t.last_at,
    timeline: buckets,
    merchants: merchants.rows.map((r) => ({ name: r.name ?? '(none)', count: r.n })),
    currencies: currencies.rows.map((r) => ({ currency: r.currency ?? '(none)', count: r.n, amount: r.amount == null ? null : Number(r.amount) })),
    producers: producers.rows.map((r) => ({ name: r.name, count: r.n })),
  })
})

// Monthly swipes and spending per category, from EDS's merchantCategory (MCC). Calendar months in the database's
// time zone, by when Falcon stored the swipe (received_at, indexed).
const MONTHS = [3, 6, 12]

// The card a swipe was made with: EDS publishes cardLast4; swipes stored before that carry a masked cardNumber
// ("•••• 1234"), whose last four digits are the same thing.
const CARD = `COALESCE(data->>'cardLast4', right(data->>'cardNumber', 4))`
const CARDS_SHOWN = 50
const MERCHANTS_SHOWN = 50

/** Per card or merchant over the range, in the insights' currency (other currencies count, but add no amount). */
function ranked(rows, currency, limit) {
  const by = new Map()
  for (const r of rows) {
    const t = by.get(r.key) ?? { key: r.key, category: null, count: 0, amount: 0, top: 0, lastAt: null }
    const n = Number(r.n)
    t.count += n
    if (r.currency === currency && r.amount != null) t.amount += Number(r.amount)
    // A merchant's category: the MCC most of its swipes carry.
    if (r.mcc && n > t.top) {
      t.top = n
      t.category = categoryOf(r.mcc)
    }
    if (r.last_at && (!t.lastAt || r.last_at > t.lastAt)) t.lastAt = r.last_at
    by.set(r.key, t)
  }
  const all = [...by.values()].sort((a, b) => b.amount - a.amount || b.count - a.count || a.key.localeCompare(b.key))
  return { total: all.length, top: all.slice(0, limit).map(({ top, ...t }) => ({ ...t, amount: Math.round(t.amount * 100) / 100 })) }
}

api.get('/insights', async (req, res) => {
  const months = Number(req.query.months ?? 6)
  if (!MONTHS.includes(months)) return res.status(400).json({ message: `months must be one of ${MONTHS.join(', ')}` })
  const card = typeof req.query.card === 'string' && req.query.card !== '' ? req.query.card : null
  if (card !== null && !/^\d{4}$/.test(card)) return res.status(400).json({ message: 'card must be the last 4 digits' })
  const merchant = typeof req.query.merchant === 'string' && req.query.merchant !== '' ? req.query.merchant.slice(0, 200) : null
  const event = consumer.registration?.event ?? null
  // $1 months, $2 event, then the filters. The card list ignores the card filter and the merchant list the merchant
  // filter, so either can be switched to another without clearing it first.
  const range = `received_at >= date_trunc('month', now()) - make_interval(months => $1 - 1)
         AND NOT malformed AND ($2::text IS NULL OR event = $2)`
  const byCard = (n) => `($${n}::text IS NULL OR ${CARD} = $${n})`
  const byMerchant = (n) => `($${n}::text IS NULL OR data->>'merchant' = $${n})`
  const amount = `sum(CASE WHEN jsonb_typeof(data->'amount') = 'number' THEN (data->>'amount')::numeric END) AS amount`
  const [rows, now, cards, merchants] = await Promise.all([
    pool.query(
      `SELECT to_char(date_trunc('month', received_at), 'YYYY-MM') AS month,
              data->>'merchantCategory' AS mcc, data->>'currency' AS currency, count(*) AS n, ${amount}
       FROM events
       WHERE ${range} AND ${byCard(3)} AND ${byMerchant(4)}
       GROUP BY 1, 2, 3`,
      [months, event, card, merchant],
    ),
    // The month the database is in, so the range matches the GROUP BY above whatever the server's clock says.
    pool.query(`SELECT to_char(now(), 'YYYY-MM') AS month`),
    pool.query(
      `SELECT ${CARD} AS key, data->>'currency' AS currency, NULL AS mcc, count(*) AS n, ${amount}
       FROM events
       WHERE ${range} AND ${byMerchant(3)} AND ${CARD} IS NOT NULL
       GROUP BY 1, 2`,
      [months, event, merchant],
    ),
    pool.query(
      `SELECT data->>'merchant' AS key, data->>'currency' AS currency, data->>'merchantCategory' AS mcc, count(*) AS n, ${amount}
       FROM events
       WHERE ${range} AND ${byCard(3)} AND data->>'merchant' IS NOT NULL
       GROUP BY 1, 2, 3`,
      [months, event, card],
    ),
  ])
  const [y, m] = now.rows[0].month.split('-').map(Number)
  const hasCategory = consumer.registration ? consumer.registration.fields?.some((f) => f.name === 'merchantCategory') : null
  const summary = summarize(rows.rows, months, new Date(Date.UTC(y, m - 1, 15)))
  const c = ranked(cards.rows, summary.currency, CARDS_SHOWN)
  const mm = ranked(merchants.rows, summary.currency, MERCHANTS_SHOWN)
  res.json({
    ...summary,
    categoryField: hasCategory,
    card,
    merchant,
    cards: c.top.map(({ key, count, amount }) => ({ card: key, count, amount })),
    cardsTotal: c.total,
    merchants: mm.top.map(({ key, category, count, amount }) => ({ name: key, category, count, amount })),
    merchantsTotal: mm.total,
  })
})

/** The currency most swipes in these rows used: amounts are summed in that one only, as in /insights. */
function mainCurrency(rows) {
  const by = new Map()
  for (const r of rows) if (r.currency) by.set(r.currency, (by.get(r.currency) ?? 0) + Number(r.n))
  return [...by.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null
}

// Every card, or every merchant, over the last months: for the Cards and Merchants views. Ranked by spend.
const LIST_LIMIT = 1000

for (const [path, key, extra] of [
  ['/cards', CARD, 'NULL'],
  ['/merchants', `data->>'merchant'`, `data->>'merchantCategory'`],
]) {
  api.get(path, async (req, res) => {
    const months = Number(req.query.months ?? 6)
    if (!MONTHS.includes(months)) return res.status(400).json({ message: `months must be one of ${MONTHS.join(', ')}` })
    const rows = await pool.query(
      `SELECT ${key} AS key, data->>'currency' AS currency, ${extra} AS mcc, count(*) AS n, max(received_at) AS last_at,
              sum(CASE WHEN jsonb_typeof(data->'amount') = 'number' THEN (data->>'amount')::numeric END) AS amount
       FROM events
       WHERE received_at >= date_trunc('month', now()) - make_interval(months => $1 - 1)
         AND NOT malformed AND ($2::text IS NULL OR event = $2) AND ${key} IS NOT NULL
       GROUP BY 1, 2, 3`,
      [months, consumer.registration?.event ?? null],
    )
    const currency = mainCurrency(rows.rows)
    const { total, top } = ranked(rows.rows, currency, LIST_LIMIT)
    res.json({
      months,
      currency,
      total,
      items: top.map(({ key: k, category, count, amount, lastAt }) => ({ key: k, category, count, amount, lastAt })),
    })
  })
}

api.get('/events', async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit ?? 50) || 50, 1), 200)
  const before = req.query.before ? Number(req.query.before) : null
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : ''
  const where = []
  const params = []
  if (consumer.registration?.event) {
    params.push(consumer.registration.event)
    where.push(`event = $${params.length}`)
  }
  if (before) {
    params.push(before)
    where.push(`id < $${params.length}`)
  }
  if (typeof req.query.card === 'string' && req.query.card) {
    params.push(req.query.card)
    where.push(`${CARD} = $${params.length}`)
  }
  if (typeof req.query.merchant === 'string' && req.query.merchant) {
    params.push(req.query.merchant)
    where.push(`data->>'merchant' = $${params.length}`)
  }
  if (q) {
    params.push(`%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`)
    where.push(`data::text ILIKE $${params.length}`)
  }
  params.push(limit)
  const rows = await pool.query(
    `SELECT id, event, version, producer, kafka_partition AS partition, kafka_offset AS offset,
            event_time AS "eventTime", received_at AS "receivedAt", malformed, data
     FROM events ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY id DESC LIMIT $${params.length}`,
    params,
  )
  res.json(rows.rows)
})

api.use((_req, res) => res.status(404).json({ message: 'Not found' }))

// Express 5 passes rejected promises from async handlers here.
api.use((err, _req, res, _next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ message: err.message })
  // express.json(): a body that is not JSON or is too big.
  if (err.status >= 400 && err.status < 500 && err.expose) return res.status(err.status).json({ message: err.message })
  console.error(err)
  res.status(500).json({ message: err.message ?? 'Internal error' })
})
