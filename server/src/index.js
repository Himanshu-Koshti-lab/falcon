import { existsSync } from 'node:fs'
import express from 'express'
import { config } from './config.js'
import { startConsumer, stopConsumer } from './consumer.js'
import { seedUsers } from './auth.js'
import { startHeartbeat, stopHeartbeat } from './heartbeat.js'
import { migrate, pool } from './db.js'
import { api } from './routes.js'

if (!config.databaseUrl) {
  console.error('DATABASE_URL is not set. Locally: make backend (it reads the PGaas database from kind). In kind: the Secret falcon-db.')
  process.exit(1)
}

// The database may come up after Falcon (a restarted cluster): try for a minute before giving up.
for (let attempt = 1; ; attempt++) {
  try {
    await migrate()
    break
  } catch (e) {
    if (attempt >= 30 || /migration .* failed/.test(e.message)) throw e
    console.warn(`database not ready (${e.message}), retrying in 2 s`)
    await new Promise((r) => setTimeout(r, 2000))
  }
}

await seedUsers()

const app = express()
app.disable('x-powered-by')
app.use((_req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' })
  next()
})

// Liveness: the process answers. Readiness: and the database too.
app.get('/healthz', (_req, res) => res.json({ status: 'UP' }))
app.get('/readyz', async (_req, res) => {
  try {
    await pool.query('SELECT 1')
    res.json({ status: 'UP' })
  } catch (e) {
    res.status(503).json({ status: 'DOWN', error: e.message })
  }
})

app.use('/api', api)

// The built UI (make build, or the Docker image). In development Vite serves it on :5177 instead.
if (existsSync(config.publicDir)) {
  app.use(express.static(config.publicDir, { index: false, maxAge: '1h' }))
  app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: config.publicDir, maxAge: 0 }))
}

const server = app.listen(config.port, () => {
  console.log(`Falcon on http://localhost:${config.port} · ERS ${config.ersUrl}`)
  startConsumer()
  startHeartbeat()
})

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, async () => {
    // Leave the Kafka group cleanly, so its partitions go to another member at once.
    stopHeartbeat()
    await stopConsumer()
    server.close(() => pool.end().then(() => process.exit(0)))
    setTimeout(() => process.exit(0), 5000).unref()
  })
}
