// Sign-in, as in EDS and PGaas: two roles (viewer: read-only; admin: also pause the consumer and manage logins),
// bcrypt password hashes, sessions in the database behind an HttpOnly cookie, double-submit CSRF, and passwords that
// travel only RSA-encrypted under a single-use nonce (see challenge()).
import { constants, createHash, generateKeyPairSync, privateDecrypt, randomBytes, timingSafeEqual } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { Router } from 'express'
import { config } from './config.js'
import { pool } from './db.js'

export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const SESSION_COOKIE = 'FALCON_SESSION'
const CSRF_COOKIE = 'XSRF-TOKEN'
const CSRF_HEADER = 'X-XSRF-TOKEN'
const ROLES = ['viewer', 'admin']
const USERNAME = /^[a-z][a-z0-9._-]{2,31}$/
const MAX_FAILURES = 5
const LOCK_MINUTES = 15
const BCRYPT_COST = 12
const NONCE_SECONDS = 60

const sha256 = (s) => createHash('sha256').update(s).digest('hex')
const token = (bytes) => randomBytes(bytes).toString('base64url')
// bcrypt reads only the first 72 bytes.
const fits = (password) => Buffer.byteLength(password, 'utf8') <= 72
// Compared against when the user does not exist, so a wrong username takes as long as a wrong password.
const dummyHash = bcrypt.hashSync('falcon-no-such-user', BCRYPT_COST)

function equal(a, b) {
  const x = Buffer.from(a ?? '')
  const y = Buffer.from(b ?? '')
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y)
}

// ---- Encrypted passwords ----------------------------------------------------------------------------------------
// The browser asks for a challenge (RSA public key + single-use nonce), encrypts `nonce + "\n" + password` with
// RSA-OAEP/SHA-256 in Web Crypto and sends only the ciphertext. open() decrypts it and burns the nonce, so a captured
// request cannot be replayed. Falcon runs as one replica: the key pair and nonces live in memory, and a restart only
// makes an open sign-in page ask for a new challenge.

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 })
const publicKey = keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
const nonces = new Map() // sha256(nonce) → expires at (ms)

function challenge() {
  const now = Date.now()
  for (const [k, t] of nonces) if (t < now) nonces.delete(k)
  if (nonces.size > 10_000) throw new HttpError(400, 'Too many sign-in attempts at once: try again in a minute')
  const nonce = token(24)
  nonces.set(sha256(nonce), now + NONCE_SECONDS * 1000)
  return { publicKey, nonce, algorithm: 'RSA-OAEP-256', expiresInSeconds: NONCE_SECONDS }
}

/** The passwords inside these ciphertexts, which must all carry the same unexpired nonce; the nonce is used up. */
function open(...ciphertexts) {
  let nonce = null
  const passwords = ciphertexts.map((c) => {
    if (typeof c !== 'string' || !c) throw new HttpError(400, 'Missing encrypted password')
    let plain
    try {
      plain = privateDecrypt({ key: keys.privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(c, 'base64')).toString('utf8')
    } catch {
      throw new HttpError(400, 'Cannot decrypt the password: reload the page and try again')
    }
    const nl = plain.indexOf('\n')
    if (nl < 1) throw new HttpError(400, 'Malformed encrypted password')
    const n = plain.slice(0, nl)
    if (nonce === null) nonce = n
    else if (!equal(nonce, n)) throw new HttpError(400, 'The encrypted passwords do not belong to the same challenge')
    return plain.slice(nl + 1)
  })
  const expires = nonce === null ? undefined : nonces.get(sha256(nonce))
  if (nonce !== null) nonces.delete(sha256(nonce))
  if (expires === undefined || expires < Date.now()) throw new HttpError(400, 'The sign-in challenge expired or was already used: try again')
  return passwords
}

function refusePlainText(...fields) {
  if (fields.some((f) => f !== undefined && f !== null)) throw new HttpError(400, 'Send passwords encrypted with /api/auth/challenge, never in plain text')
}

// ---- Logins -----------------------------------------------------------------------------------------------------

function checkUsername(username) {
  if (typeof username !== 'string' || !USERNAME.test(username)) {
    throw new HttpError(400, "Username: 3-32 characters, lowercase letters, digits, '.', '_' or '-', starting with a letter")
  }
}

function checkPassword(password) {
  if (typeof password !== 'string' || password.length < 12 || !fits(password)) throw new HttpError(400, 'Password: at least 12 characters and at most 72 bytes')
}

function checkRole(role) {
  if (!ROLES.includes(role)) throw new HttpError(400, 'Role must be viewer or admin')
}

const view = (r) => ({ username: r.username, role: r.role, createdAt: r.created_at, locked: r.locked_until !== null && new Date(r.locked_until) > new Date() })

/** The user when the password matches and the account is not locked; counts the failure otherwise. */
async function verify(username, password) {
  if (typeof username !== 'string' || typeof password !== 'string' || !USERNAME.test(username) || !fits(password)) {
    await bcrypt.compare('x', dummyHash)
    return null
  }
  const { rows } = await pool.query('SELECT * FROM app_user WHERE username = $1', [username])
  const u = rows[0]
  if (!u) {
    await bcrypt.compare(password, dummyHash)
    return null
  }
  const ok = await bcrypt.compare(password, u.password_hash)
  if (u.locked_until && new Date(u.locked_until) > new Date()) return null
  if (!ok) {
    // The fifth failure in a row locks the account for a while and starts the count again.
    await pool.query(
      `UPDATE app_user SET failed_logins = CASE WHEN failed_logins + 1 >= $2 THEN 0 ELSE failed_logins + 1 END,
                           locked_until = CASE WHEN failed_logins + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE locked_until END
       WHERE username = $1`,
      [username, MAX_FAILURES, LOCK_MINUTES],
    )
    return null
  }
  if (u.failed_logins || u.locked_until) await pool.query('UPDATE app_user SET failed_logins = 0, locked_until = NULL WHERE username = $1', [username])
  return { username: u.username, role: u.role }
}

/** Whether the password is this user's, without counting a failure. For the dev login list. */
async function matches(username, password) {
  if (!password || !fits(password)) return null
  const { rows } = await pool.query('SELECT username, role, password_hash FROM app_user WHERE username = $1', [username])
  return rows[0] && (await bcrypt.compare(password, rows[0].password_hash)) ? { username: rows[0].username, role: rows[0].role } : null
}

async function createUser(username, password, role) {
  checkUsername(username)
  checkPassword(password)
  checkRole(role)
  const hash = await bcrypt.hash(password, BCRYPT_COST)
  const res = await pool.query('INSERT INTO app_user (username, password_hash, role) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [username, hash, role])
  if (res.rowCount === 0) throw new HttpError(409, `User ${username} already exists`)
}

/** Sets a new password, unlocks the account and signs the user out everywhere. */
async function setPassword(username, password) {
  checkPassword(password)
  const hash = await bcrypt.hash(password, BCRYPT_COST)
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const res = await client.query('UPDATE app_user SET password_hash = $2, failed_logins = 0, locked_until = NULL WHERE username = $1', [username, hash])
    if (res.rowCount === 0) throw new HttpError(404, 'No such user')
    await client.query('DELETE FROM login_session WHERE username = $1', [username])
    await client.query('COMMIT')
  } catch (e) {
    await client.query('ROLLBACK')
    throw e
  } finally {
    client.release()
  }
}

/** Runs a change that may take away an admin; the table lock makes two such changes take turns. */
async function keepingAnAdmin(username, change) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('LOCK TABLE app_user IN SHARE ROW EXCLUSIVE MODE')
    const { rows } = await client.query('SELECT role FROM app_user WHERE username = $1', [username])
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

async function setRole(username, role) {
  checkRole(role)
  await keepingAnAdmin(username, async (client, current, admins) => {
    if (current === 'admin' && role === 'viewer' && admins <= 1) throw new HttpError(409, NEED_ADMIN)
    await client.query('UPDATE app_user SET role = $2 WHERE username = $1', [username, role])
  })
}

async function deleteUser(username) {
  await keepingAnAdmin(username, async (client, current, admins) => {
    if (current === 'admin' && admins <= 1) throw new HttpError(409, NEED_ADMIN)
    await client.query('DELETE FROM app_user WHERE username = $1', [username]) // sessions go with it (ON DELETE CASCADE)
  })
}

/**
 * Creates the configured admin (FALCON_ADMIN_PASSWORD) and viewer (FALCON_VIEWER_PASSWORD) when those usernames do
 * not exist yet. A login that exists is never changed here: passwords are changed in the UI. Falcon will not start
 * without any login at all.
 */
export async function seedUsers() {
  const a = config.auth
  for (const [username, password, role] of [
    [a.adminUsername, a.adminPassword, 'admin'],
    [a.viewerUsername, a.viewerPassword, 'viewer'],
  ]) {
    if (!password) continue
    const { rowCount } = await pool.query('SELECT 1 FROM app_user WHERE username = $1', [username])
    if (rowCount) continue
    await createUser(username, password, role)
    console.log(`Created the ${role} login '${username}'`)
  }
  const n = Number((await pool.query('SELECT count(*) AS n FROM app_user')).rows[0].n)
  if (n === 0) throw new Error('No Falcon logins yet: set FALCON_ADMIN_PASSWORD (at least 12 characters; optionally FALCON_ADMIN_USERNAME) to create the first admin')
  if (a.devLogin) console.warn('FALCON_DEV_LOGIN is on: the sign-in page shows the seeded logins with their passwords. Development only!')
}

// ---- Sessions ---------------------------------------------------------------------------------------------------

const idleMs = () => config.auth.sessionIdleMinutes * 60_000
const maxMs = () => config.auth.sessionMaxHours * 3_600_000

/** Starts a session and returns the token for the cookie. Also clears out expired sessions. */
async function createSession(username) {
  const t = token(32)
  await pool.query(
    `DELETE FROM login_session WHERE last_seen < now() - make_interval(secs => $1) OR created_at < now() - make_interval(secs => $2)`,
    [idleMs() / 1000, maxMs() / 1000],
  )
  await pool.query('INSERT INTO login_session (token_hash, username) VALUES ($1, $2)', [sha256(t), username])
  return t
}

async function lookupSession(t) {
  const { rows } = await pool.query(
    `SELECT s.token_hash, s.username, u.role,
            s.last_seen < now() - make_interval(secs => $2) OR s.created_at < now() - make_interval(secs => $3) AS expired,
            s.last_seen < now() - interval '60 seconds' AS stale
     FROM login_session s JOIN app_user u USING (username) WHERE s.token_hash = $1`,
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
  return { username: s.username, role: s.role }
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

function setSessionCookie(req, res, value, maxAgeMs) {
  res.cookie(SESSION_COOKIE, value, { httpOnly: true, secure: config.auth.secureCookie || req.secure, sameSite: 'strict', path: '/', maxAge: maxAgeMs })
}

const PUBLIC = new Set(['GET /auth/csrf', 'GET /auth/challenge', 'POST /auth/login', 'POST /auth/logout', 'GET /auth/dev-accounts'])

/**
 * Who may call what, for everything under /api. Sign-in endpoints are public. Everything else needs a signed-in user:
 * viewers may read (GET), changes and login management need an admin. Every change also needs the CSRF header that
 * matches the XSRF-TOKEN cookie (double submit), sign-in included.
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
  const adminOnly = req.path === '/users' || req.path.startsWith('/users/') || (req.method !== 'GET' && key !== 'POST /auth/password')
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
  if (!req.cookieJar[CSRF_COOKIE]) res.cookie(CSRF_COOKIE, token(32), { sameSite: 'strict', path: '/', secure: config.auth.secureCookie || req.secure })
  res.status(204).end()
})

/** RSA public key + single-use nonce; the browser encrypts nonce + "\n" + password with them. */
authApi.get('/auth/challenge', (_req, res) => res.json(challenge()))

/** Development only (FALCON_DEV_LOGIN=true): the seeded logins with their passwords, while those still match. */
authApi.get('/auth/dev-accounts', async (_req, res) => {
  if (!config.auth.devLogin) throw new HttpError(404, 'Not found')
  const a = config.auth
  const out = []
  for (const [username, password] of [
    [a.adminUsername, a.adminPassword],
    [a.viewerUsername, a.viewerPassword],
  ]) {
    const u = await matches(username, password)
    if (u) out.push({ ...u, password })
  }
  res.json(out)
})

authApi.post('/auth/login', async (req, res) => {
  const { username, credential, password } = req.body ?? {}
  refusePlainText(password)
  const [secret] = open(credential)
  const user = await verify(username, secret)
  if (!user) throw new HttpError(401, 'Wrong username or password, or the account is locked for a while after too many tries')
  setSessionCookie(req, res, await createSession(user.username), maxMs())
  res.json(user)
})

authApi.post('/auth/logout', async (req, res) => {
  const t = req.cookieJar[SESSION_COOKIE]
  if (t) await pool.query('DELETE FROM login_session WHERE token_hash = $1', [sha256(t)])
  setSessionCookie(req, res, '', 0)
  res.status(204).end()
})

authApi.get('/auth/me', (req, res) => res.json(req.user))

/** Changes your own password and signs you out on every other device. */
authApi.post('/auth/password', async (req, res) => {
  const { current, next, currentPassword, newPassword } = req.body ?? {}
  refusePlainText(currentPassword, newPassword)
  const [oldPw, newPw] = open(current, next)
  if (!(await verify(req.user.username, oldPw))) throw new HttpError(403, 'Current password is wrong')
  await setPassword(req.user.username, newPw)
  // setPassword signed the user out everywhere; this browser asked for the change, so give it a new session.
  setSessionCookie(req, res, await createSession(req.user.username), maxMs())
  res.status(204).end()
})

authApi.get('/users', async (_req, res) => {
  const { rows } = await pool.query('SELECT username, role, created_at, locked_until FROM app_user ORDER BY username')
  res.json(rows.map(view))
})

authApi.post('/users', async (req, res) => {
  const { username, credential, role, password } = req.body ?? {}
  refusePlainText(password)
  await createUser(username, open(credential)[0], role)
  res.status(201).end()
})

authApi.put('/users/:username/password', async (req, res) => {
  refusePlainText(req.body?.password)
  await setPassword(req.params.username, open(req.body?.credential)[0])
  res.status(204).end()
})

authApi.put('/users/:username/role', async (req, res) => {
  await setRole(req.params.username, req.body?.role)
  res.status(204).end()
})

authApi.delete('/users/:username', async (req, res) => {
  if (req.params.username === req.user.username) throw new HttpError(409, 'You cannot delete your own login')
  await deleteUser(req.params.username)
  res.status(204).end()
})
