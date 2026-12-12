// Every setting comes from the environment (docs/configuration.md lists them).

function int(name, fallback) {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback
  const n = Number.parseInt(raw, 10)
  if (!Number.isFinite(n) || n < 0) throw new Error(`${name} must be a whole number, got "${raw}"`)
  return n
}

export const config = {
  port: int('PORT', 8099),
  // Written by pgaas-agent into the Secret falcon-db (kind), or exported by scripts/pgaas-db.sh (local run).
  databaseUrl: process.env.DATABASE_URL ?? '',
  ersUrl: (process.env.ERS_URL ?? 'http://localhost:8098').replace(/\/+$/, ''),
  // The access key of Falcon's approved CONSUMER registration in ERS (ers_…). Never sent to the browser.
  ersKey: process.env.ERS_KEY ?? '',
  // Per call to ERS: how many events at most, and how long ERS may wait for the first one.
  pollMax: int('FALCON_POLL_MAX', 100),
  pollWaitMs: int('FALCON_POLL_WAIT_MS', 5000),
  // After an error (ERS down, 503 while its consumer starts), wait this long before the next call.
  retryMs: int('FALCON_RETRY_MS', 5000),
  // Fields the registration marks sensitive are masked before they are stored. Off only for local experiments.
  maskSensitive: (process.env.FALCON_MASK_SENSITIVE ?? 'true') !== 'false',
  publicDir: process.env.FALCON_PUBLIC_DIR ?? new URL('../../frontend/dist', import.meta.url).pathname,
}
