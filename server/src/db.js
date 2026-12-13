import { readdir, readFile } from 'node:fs/promises'
import pg from 'pg'
import { config } from './config.js'

// timestamptz as ISO strings, bigint (offsets, counts) as numbers: they stay far below 2^53 here.
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number(v))

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 5 })
// An idle connection the database closes (restart, outage, failover) is reported here. Without a listener Node treats
// it as an unhandled error and the whole process exits; the pool simply opens a new connection next time.
pool.on('error', (e) => console.error(`database: idle connection lost: ${e.message}`))

const MIGRATIONS = new URL('../migrations/', import.meta.url)
// Any constant: two Falcon pods starting at once take turns instead of both creating the tables.
const LOCK = 47_110_901

/** Applies the files in migrations/ that have not run yet, in name order, each in its own transaction. */
export async function migrate() {
  const client = await pool.connect()
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK])
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`)
    const done = new Set((await client.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name))
    const files = (await readdir(MIGRATIONS)).filter((f) => f.endsWith('.sql')).sort()
    for (const file of files) {
      if (done.has(file)) continue
      const sql = await readFile(new URL(file, MIGRATIONS), 'utf8')
      await client.query('BEGIN')
      try {
        await client.query(sql)
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file])
        await client.query('COMMIT')
        console.log(`migration ${file} applied`)
      } catch (e) {
        await client.query('ROLLBACK')
        throw new Error(`migration ${file} failed: ${e.message}`)
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK]).catch(() => {})
    client.release()
  }
}

/** Stores a batch from Kafka. Returns how many were new (a redelivered record, or a swipeId seen before, is skipped). */
export async function saveEvents(event, records) {
  if (records.length === 0) return 0
  const values = []
  const params = []
  records.forEach((r, i) => {
    const p = i * 8
    values.push(`($${p + 1}, $${p + 2}, $${p + 3}, $${p + 4}, $${p + 5}, $${p + 6}, $${p + 7}, $${p + 8})`)
    params.push(event, r.version ?? null, r.producer ?? null, r.partition, r.offset, r.timestamp ?? null, r.malformed === true, r.data == null ? null : JSON.stringify(r.data))
  })
  const res = await pool.query(
    `INSERT INTO events (event, version, producer, kafka_partition, kafka_offset, event_time, malformed, data)
     VALUES ${values.join(', ')}
     ON CONFLICT DO NOTHING`,
    params,
  )
  return res.rowCount ?? 0
}
