// Sign-in with Heimdall (OIDC, see oidc.js). Falcon keeps no passwords. A user is a Heimdall account, known by its
// "sub", with one of two Falcon roles (viewer: read-only; admin: also pause the consumer and manage users). Only
// accounts an admin added (or FALCON_ADMINS / FALCON_VIEWERS listed) get in. Sessions live in the database behind an
// HttpOnly cookie; every change needs the double-submit CSRF header.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { Router } from 'express'
import { config } from './config.js'
import { pool } from './db.js'
import { finishLogin, logoutUrl, startLogin } from './oidc.js'

export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const SESSION_COOKIE = 'FALCON_SESSION'
const STATE_COOKIE = 'FALCON_OIDC_STATE'
const CSRF_COOKIE = 'XSRF-TOKEN'
const CSRF_HEADER = 'X-XSRF-TOKEN'
const ROLES = ['viewer', 'admin']
// Heimdall's subs are UUIDs; any OIDC sub is at most 255 ASCII characters, Falcon stores up to 64.
const SUB = /^[\x21-\x7e]{1,64}$/

const sha256 = (s) => createHash('sha256').update(s).digest('hex')
const token = (bytes) => randomBytes(bytes).toString('base64url')

function equal(a, b) {
  const x = Buffer.from(a ?? '')
  const y = Buffer.from(b ?? '')
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y)
}

// ---- Users ------------------------------------------------------------------------------------------------------

function checkSub(sub) {
  if (typeof sub !== 'string' || !SUB.test(sub.trim())) throw new HttpError(400, 'Heimdall user id: the "sub" of the account, e.g. d2e88d69-8c14-4b96-957a-c94d840352c0')
  return sub.trim()
}

function checkRole(role) {
  if (!ROLES.includes(role)) throw new HttpError(400, 'Role must be viewer or admin')
}

const view = (r) => ({
  sub: r.sub,
  role: r.role,
  username: r.username,
  name: r.name,
  email: r.email,
  note: r.note,
  createdAt: r.created_at,
  lastLoginAt: r.last_login_at,
})

async function addUser(sub, role, note) {
  sub = checkSub(sub)
  checkRole(role)
  const n = typeof note === 'string' ? note.trim().slice(0, 128) || null : null
  const res = await pool.query('INSERT INTO app_user (sub, role, note) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [sub, role, n])
  if (res.rowCount === 0) throw new HttpError(409, 'That Heimdall user is already in Falcon')
}

/** Runs a change that may take away an admin; the table lock makes two such changes take turns. */
async function keepingAnAdmin(sub, change) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('LOCK TABLE app_user IN SHARE ROW EXCLUSIVE MODE')
    const { rows } = await client.query('SELECT role FROM app_user WHERE sub = $1', [sub])
    if (!rows[0]) throw new HttpError(404, 'No such user')
    const admins = Number((await client.query("SELECT count(*) AS n FROM app_user WHERE role = 'admin'")).rows[0].n)
    await change(client, rows[0].role, admins)
    await client.query('COMMIT')
  } catch (e) {
    await client.query('ROLLBACK')
    throw e
  } finally {
    client.release()
  }
}

const NEED_ADMIN = 'Falcon needs at least one admin'

async function setRole(sub, role) {
  checkRole(role)
  await keepingAnAdmin(sub, async (client, current, admins) => {
    if (current === 'admin' && role === 'viewer' && admins <= 1) throw new HttpError(409, NEED_ADMIN)
    await client.query('UPDATE app_user SET role = $2 WHERE sub = $1', [sub, role])
  })
}

async function deleteUser(sub) {
  await keepingAnAdmin(sub, async (client, current, admins) => {
    if (current === 'admin' && admins <= 1) throw new HttpError(409, NEED_ADMIN)
    await client.query('DELETE FROM app_user WHERE sub = $1', [sub]) // sessions go with it (ON DELETE CASCADE)
  })
}

/**
 * Adds the Heimdall accounts in FALCON_ADMINS / FALCON_VIEWERS that Falcon does not know yet. A known user is never
 * changed here: roles are changed on the Users screen. Falcon will not start without any admin.
 */
export async function seedUsers() {
  const { admins, viewers } = config.auth
  for (const [subs, role] of [
    [admins, 'admin'],
    [viewers, 'viewer'],
  ]) {
    for (const raw of subs) {
      const sub = checkSub(raw)
      const res = await pool.query('INSERT INTO app_user (sub, role, note) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [sub, role, `from FALCON_${role.toUpperCase()}S`])
      if (res.rowCount) console.log(`Added Heimdall user ${sub} as ${role}`)
    }
  }
  const n = Number((await pool.query("SELECT count(*) AS n FROM app_user WHERE role = 'admin'")).rows[0].n)
  if (n === 0) throw new Error('No Falcon admin yet: set FALCON_ADMINS to the Heimdall user id ("sub") of the first admin')
  if (!config.oidc.clientSecret) console.warn('FALCON_OIDC_CLIENT_SECRET is not set: sign-in with Heimdall will fail until it is')
}

// ---- Sessions ---------------------------------------------------------------------------------------------------

const idleMs = () => config.auth.sessionIdleMinutes * 60_000
const maxMs = () => config.auth.sessionMaxHours * 3_600_000

/** Starts a session and returns the token for the cookie. Also clears out expired sessions. */
async function createSession(sub, idToken) {
  const t = token(32)
  await pool.query(
    `DELETE FROM login_session WHERE last_seen < now() - make_interval(secs => $1) OR created_at < now() - make_interval(secs => $2)`,
    [idleMs() / 1000, maxMs() / 1000],
  )
  await pool.query('INSERT INTO login_session (token_hash, sub, id_token) VALUES ($1, $2, $3)', [sha256(t), sub, idToken])
  return t
}

async function lookupSession(t) {
  const { rows } = await pool.query(
    `SELECT s.token_hash, u.sub, u.role, u.username, u.name, u.email,
            s.last_seen < now() - make_interval(secs => $2) OR s.created_at < now() - make_interval(secs => $3) AS expired,
            s.last_seen < now() - interval '60 seconds' AS stale
     FROM login_session s JOIN app_user u USING (sub) WHERE s.token_hash = $1`,
    [sha256(t), idleMs() / 1000, maxMs() / 1000],
  )
  const s = rows[0]
  if (!s) return null
  if (s.expired) {
    await pool.query('DELETE FROM login_session WHERE token_hash = $1', [s.token_hash])
    return null
  }
  // The UI polls every few seconds: move last_seen at most once a minute.
  if (s.stale) await pool.query('UPDATE login_session SET last_seen = now() WHERE token_hash = $1', [s.token_hash])
  return { sub: s.sub, role: s.role, username: s.username ?? s.sub, name: s.name, email: s.email }
}

// ---- HTTP -------------------------------------------------------------------------------------------------------

function cookies(req) {
  const out = {}
  for (const part of (req.get('Cookie') ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i < 0) continue
    try {
      out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim())
    } catch {
      // a cookie that is not ours
    }
  }
  return out
}

const secure = (req) => config.auth.secureCookie || req.secure

function setSessionCookie(req, res, value, maxAgeMs) {
  res.cookie(SESSION_COOKIE, value, { httpOnly: true, secure: secure(req), sameSite: 'strict', path: '/', maxAge: maxAgeMs })
}

const PUBLIC = new Set(['GET /auth/csrf', 'GET /auth/login', 'GET /auth/callback', 'POST /auth/logout'])

/**
 * Who may call what, for everything under /api. Sign-in endpoints are public. Everything else needs a signed-in user:
 * viewers may read (GET), changes and user management need an admin. Every change also needs the CSRF header that
 * matches the XSRF-TOKEN cookie (double submit), sign-out included.
 */
export async function guard(req, res, next) {
  const c = cookies(req)
  req.cookieJar = c
  if (req.method !== 'GET' && req.method !== 'HEAD' && !equal(c[CSRF_COOKIE], req.get(CSRF_HEADER))) {
    return res.status(403).json({ message: 'Forbidden (sign in again if the page was open for a long time)' })
  }
  const key = `${req.method} ${req.path}`
  if (PUBLIC.has(key)) return next()
  req.user = c[SESSION_COOKIE] ? await lookupSession(c[SESSION_COOKIE]) : null
  if (!req.user) return res.status(401).json({ message: 'Sign in first' })
  const adminOnly = req.path === '/users' || req.path.startsWith('/users/') || req.method !== 'GET'
  if (adminOnly && req.user.role !== 'admin') {
    return res.status(403).json({ message: req.method === 'GET' ? 'Only admins can see this' : 'Only admins can do this: viewers have read-only access' })
  }
  next()
}

export const authApi = Router()

const noStore = (_req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
}
authApi.use('/auth', noStore)

/** Sets the XSRF-TOKEN cookie the UI echoes back in X-XSRF-TOKEN on every change. */
authApi.get('/auth/csrf', (req, res) => {
  if (!req.cookieJar[CSRF_COOKIE]) res.cookie(CSRF_COOKIE, token(32), { sameSite: 'strict', path: '/', secure: secure(req) })
  res.status(204).end()
})

/** Back to the sign-in page with a message (and, for an account Falcon does not know, its id to pass to an admin). */
function backToSignIn(res, error, sub) {
  const q = new URLSearchParams({ signin: error })
  if (sub) q.set('sub', sub)
  res.redirect(303, `/?${q}`)
}

/** Sends the browser to Heimdall. The state is also bound to this browser by a short-lived cookie (login CSRF). */
authApi.get('/auth/login', async (req, res) => {
  let started
  try {
    started = await startLogin()
  } catch (e) {
    console.error(`sign-in: ${e.message}`)
    return backToSignIn(res, 'unavailable')
  }
  // Lax, not Strict: it must come along when Heimdall redirects the browser back (a top-level GET).
  res.cookie(STATE_COOKIE, started.state, { httpOnly: true, secure: secure(req), sameSite: 'lax', path: '/api/auth/callback', maxAge: 600_000 })
  res.redirect(303, started.url)
})

/** Heimdall sends the browser back here with a code (or an error, e.g. the user pressed Cancel). */
authApi.get('/auth/callback', async (req, res) => {
  const { state, code, error } = req.query
  const bound = req.cookieJar[STATE_COOKIE]
  res.clearCookie(STATE_COOKIE, { path: '/api/auth/callback' })
  if (error) return backToSignIn(res, error === 'access_denied' ? 'cancelled' : 'failed')
  if (typeof state !== 'string' || !equal(bound, state)) return backToSignIn(res, 'expired')
  let claims, idToken
  try {
    ;({ claims, idToken } = await finishLogin(state, code))
  } catch (e) {
    console.error(`sign-in: ${e.message}`)
    return backToSignIn(res, 'failed')
  }
  // Only accounts Falcon knows get in; their name and email are refreshed from Heimdall at every sign-in.
  const { rows } = await pool.query(
    `UPDATE app_user SET username = $2, name = $3, email = $4, last_login_at = now() WHERE sub = $1 RETURNING sub`,
    [claims.sub, str(claims.preferred_username, 64), str(claims.name, 128), str(claims.email, 254)],
  )
  if (!rows[0]) {
    console.log(`sign-in refused: Heimdall user ${claims.sub} (${claims.preferred_username ?? '?'}) is not in Falcon`)
    return backToSignIn(res, 'not-allowed', claims.sub)
  }
  setSessionCookie(req, res, await createSession(claims.sub, idToken), maxMs())
  res.redirect(303, '/')
})

const str = (v, max) => (typeof v === 'string' && v ? v.slice(0, max) : null)

/** Ends the Falcon session; the answer says where to sign out at Heimdall too (the UI goes there). */
authApi.post('/auth/logout', async (req, res) => {
  const t = req.cookieJar[SESSION_COOKIE]
  let idToken = null
  if (t) {
    const { rows } = await pool.query('DELETE FROM login_session WHERE token_hash = $1 RETURNING id_token', [sha256(t)])
    idToken = rows[0]?.id_token ?? null
  }
  setSessionCookie(req, res, '', 0)
  let heimdall = null
  try {
    heimdall = await logoutUrl(idToken)
  } catch (e) {
    console.error(`sign-out at Heimdall: ${e.message}`)
  }
  res.json({ logoutUrl: heimdall })
})

authApi.get('/auth/me', (req, res) => res.json({ ...req.user, heimdall: config.oidc.issuer }))

authApi.get('/users', async (_req, res) => {
  const { rows } = await pool.query('SELECT * FROM app_user ORDER BY username NULLS LAST, created_at')
  res.json(rows.map(view))
})

authApi.post('/users', async (req, res) => {
  const { sub, role, note } = req.body ?? {}
  await addUser(sub, role, note)
  res.status(201).end()
})

authApi.put('/users/:sub/role', async (req, res) => {
  await setRole(req.params.sub, req.body?.role)
  res.status(204).end()
})

authApi.delete('/users/:sub', async (req, res) => {
  if (req.params.sub === req.user.sub) throw new HttpError(409, 'You cannot remove yourself')
  await deleteUser(req.params.sub)
  res.status(204).end()
})
