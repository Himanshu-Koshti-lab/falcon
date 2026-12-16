// Every setting comes from the environment (docs/configuration.md lists them).

function int(name, fallback) {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback
  const n = Number.parseInt(raw, 10)
  if (!Number.isFinite(n) || n < 0) throw new Error(`${name} must be a whole number, got "${raw}"`)
  return n
}

function list(name) {
  return (process.env[name] ?? '').split(',').map((s) => s.trim()).filter(Boolean)
}

export const config = {
  port: int('PORT', 8099),
  // Written by pgaas-agent into the Secret falcon-db (kind), or exported by scripts/pgaas-db.sh (local run).
  databaseUrl: process.env.DATABASE_URL ?? '',
  ersUrl: (process.env.ERS_URL ?? 'http://localhost:8098').replace(/\/+$/, ''),
  // The access key of Falcon's approved CONSUMER registration in ERS (ers_…). Never sent to the browser.
  ersKey: process.env.ERS_KEY ?? '',
  // How often Falcon asks ERS whether its registration still stands (it stops reading on 401).
  registrationCheckMs: int('FALCON_ERS_CHECK_MS', 60_000),
  // Until ERS answers, or after an error, ask again this often.
  retryMs: int('FALCON_RETRY_MS', 5000),
  // Kafka brokers to use instead of the bootstrapServers ERS hands out: for a local run against a kind ERS, whose
  // address is only reachable inside the cluster. Comma-separated.
  kafkaBrokers: process.env.FALCON_KAFKA_BROKERS ?? '',
  // Fields the registration marks sensitive are masked before they are stored. Off only for local experiments.
  maskSensitive: (process.env.FALCON_MASK_SENSITIVE ?? 'true') !== 'false',
  // Sign-in with Heimdall (OIDC), next to Falcon's own password logins: see docs/heimdall.md.
  oidc: {
    // The address browsers use for Heimdall, and the "iss" of its tokens. kind dev: the port-forward.
    issuer: (process.env.HEIMDALL_ISSUER ?? 'http://localhost:8196').replace(/\/+$/, ''),
    // Optional: another address of the same Heimdall for Falcon's own calls (token, keys), e.g. the Service in kind.
    backChannelUrl: (process.env.HEIMDALL_URL ?? '').replace(/\/+$/, ''),
    clientId: process.env.FALCON_OIDC_CLIENT_ID || 'falcon',
    // The client secret Heimdall showed once when Falcon was registered. Never sent to the browser. Without it the
    // "Sign in with Heimdall" button is hidden and only password logins work.
    clientSecret: process.env.FALCON_OIDC_CLIENT_SECRET ?? '',
    // Where browsers reach Falcon: the redirect URI is <this>/api/auth/callback and must be registered at Heimdall.
    publicUrl: (process.env.FALCON_PUBLIC_URL ?? 'http://localhost:8099').replace(/\/+$/, ''),
  },
  auth: {
    // Password logins created at start-up when that username does not exist yet: an admin and, optionally, a viewer.
    adminUsername: process.env.FALCON_ADMIN_USERNAME || 'admin',
    adminPassword: process.env.FALCON_ADMIN_PASSWORD ?? '',
    viewerUsername: process.env.FALCON_VIEWER_USERNAME || 'viewer',
    viewerPassword: process.env.FALCON_VIEWER_PASSWORD ?? '',
    // Heimdall accounts (their "sub") added as admin or viewer at start-up when Falcon does not know them yet; after
    // that, roles are changed on the Users screen. Comma-separated. Falcon will not start without any admin.
    admins: list('FALCON_ADMINS'),
    viewers: list('FALCON_VIEWERS'),
    // A session ends after this long without requests, or this long after sign-in, whichever comes first.
    sessionIdleMinutes: int('FALCON_SESSION_IDLE_MINUTES', 60),
    sessionMaxHours: int('FALCON_SESSION_MAX_HOURS', 12),
    // Mark the session cookie Secure. Turn on when Falcon is served over HTTPS behind a proxy.
    secureCookie: process.env.FALCON_SECURE_COOKIE === 'true',
    // DEVELOPMENT ONLY: the sign-in page lists the seeded password logins with their passwords (while those still
    // match) for one-click sign-in. Never where others can reach Falcon.
    devLogin: process.env.FALCON_DEV_LOGIN === 'true',
  },
  publicDir: process.env.FALCON_PUBLIC_DIR ?? new URL('../../frontend/dist', import.meta.url).pathname,
}
