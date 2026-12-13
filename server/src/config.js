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
  auth: {
    // Logins created at start-up when that username does not exist yet: the admin and, optionally, a viewer
    // (read-only). With no logins at all and no FALCON_ADMIN_PASSWORD, Falcon refuses to start.
    adminUsername: process.env.FALCON_ADMIN_USERNAME || 'admin',
    adminPassword: process.env.FALCON_ADMIN_PASSWORD ?? '',
    viewerUsername: process.env.FALCON_VIEWER_USERNAME || 'viewer',
    viewerPassword: process.env.FALCON_VIEWER_PASSWORD ?? '',
    // A session ends after this long without requests, or this long after sign-in, whichever comes first.
    sessionIdleMinutes: int('FALCON_SESSION_IDLE_MINUTES', 60),
    sessionMaxHours: int('FALCON_SESSION_MAX_HOURS', 12),
    // Mark the session cookie Secure. Turn on when Falcon is served over HTTPS behind a proxy.
    secureCookie: process.env.FALCON_SECURE_COOKIE === 'true',
    // DEVELOPMENT ONLY: the sign-in page lists the seeded admin and viewer with their passwords (while those still
    // match) for one-click sign-in. Never where others can reach Falcon.
    devLogin: process.env.FALCON_DEV_LOGIN === 'true',
  },
  publicDir:process.env.FALCON_PUBLIC_DIR ?? new URL('../../frontend/dist', import.meta.url).pathname,
}
