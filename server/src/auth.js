// Sign-in, two ways into one list of users, each with a Falcon role (viewer: read-only; admin: also pause the consumer
// and manage users):
//   - password: Falcon's own logins, username or email + password, as in EDS and PGaas. bcrypt hashes, a lock after 5
//     wrong passwords, and passwords that travel only RSA-encrypted under a single-use nonce (see challenge());
//   - Heimdall: "Sign in with Heimdall" (OIDC, see oidc.js), for Heimdall accounts an admin let in, known by their sub.
// Sessions live in the database behind an HttpOnly cookie; every change needs the double-submit CSRF header.
import { constants, createHash, generateKeyPairSync, privateDecrypt, randomBytes, timingSafeEqual } from 'node:crypto'
import bcrypt from 'bcryptjs'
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
// After signing out of Falcon (only), the ID token of a Heimdall sign-in: the sign-in page then says who is still
// signed in at Heimdall and offers "Sign out of Heimdall too" (which needs it as id_token_hint).
const HEIMDALL_HINT_COOKIE = 'FALCON_HEIMDALL_HINT'
const HINT_PATH = '/api/auth'
const CSRF_COOKIE = 'XSRF-TOKEN'
const CSRF_HEADER = 'X-XSRF-TOKEN'
const ROLES = ['viewer', 'admin']
const USERNAME = /^[a-z][a-z0-9._-]{2,31}$/
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,189}\.[^\s@]{2,}$/
// Heimdall's subs are UUIDs; Falcon stores any printable ASCII sub up to 64 characters.
const SUB = /^[\x21-\x7e]{1,64}$/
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

const heimdallEnabled = () => Boolean(config.oidc.clientSecret)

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

// ---- Users ------------------------------------------------------------------------------------------------------

function checkUsername(username) {
  if (typeof username !== 'string' || !USERNAME.test(username)) {
    throw new HttpError(400, "Username: 3-32 characters, lowercase letters, digits, '.', '_' or '-', starting with a letter")
  }
}

function checkEmail(email) {
  if (email === null) return null
  if (typeof email !== 'string' || email.length > 254 || !EMAIL.test(email.trim())) throw new HttpError(400, 'That is not an email address')
  return email.trim().toLowerCase()
}

function checkPassword(password) {
  if (typeof password !== 'string' || password.length < 12 || !fits(password)) throw new HttpError(400, 'Password: at least 12 characters and at most 72 bytes')
}

function checkSub(sub) {
  if (typeof sub !== 'string' || !SUB.test(sub.trim())) throw new HttpError(400, 'Heimdall user id: the "sub" of the account, e.g. d2e88d69-8c14-4b96-957a-c94d840352c0')
  return sub.trim()
}

function checkRole(role) {
  if (!ROLES.includes(role)) throw new HttpError(400, 'Role must be viewer or admin')
}

const view = (r) => ({
  id: r.id,
  kind: r.kind,
  role: r.role,
  username: r.username,
  email: r.email,
  name: r.name,
  sub: r.sub,
  note: r.note,
  createdAt: r.created_at,
  lastLoginAt: r.last_login_at,
  locked: r.locked_until !== null && new Date(r.locked_until) > new Date(),
})

/** The password user when the password matches and the account is not locked; counts the failure otherwise. */
async function verify(login, password) {
  const name = typeof login === 'string' ? login.trim().toLowerCase() : ''
  if (!name || name.length > 254 || typeof password !== 'string' || !fits(password)) {
    await bcrypt.compare('x', dummyHash)
    return null
  }
  // A username, or the email of a password login.
  const { rows } = await pool.query(
    `SELECT * FROM app_user WHERE kind = 'password' AND (lower(username) = $1 OR lower(email) = $1) ORDER BY lower(username) = $1 DESC LIMIT 1`,
    [name],
  )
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
       WHERE id = $1`,
      [u.id, MAX_FAILURES, LOCK_MINUTES],
    )
    return null
  }
  await pool.query('UPDATE app_user SET failed_logins = 0, locked_until = NULL, last_login_at = now() WHERE id = $1', [u.id])
  return u
}

/** Whether the password is this login's, without counting a failure. For the dev login list. */
async function matches(username, password) {
  if (!password || !fits(password)) return null
  const { rows } = await pool.query(`SELECT username, role, password_hash FROM app_user WHERE kind = 'password' AND lower(username) = lower($1)`, [username])
  return rows[0] && (await bcrypt.compare(password, rows[0].password_hash)) ? { username: rows[0].username, role: rows[0].role } : null
}

async function insert(sql, params, taken) {
  try {
    const res = await pool.query(sql, params)
    if (res.rowCount === 0) throw new HttpError(409, taken)
  } catch (e) {
    if (e.code === '23505') throw new HttpError(409, taken) // a unique index: username, email or sub taken
    throw e
  }
}

async function createPasswordUser({ username, email = null, password, role, name = null }) {
  checkUsername(username)
  const mail = checkEmail(email || null)
  checkPassword(password)
  checkRole(role)
  const hash = await bcrypt.hash(password, BCRYPT_COST)
  await insert(
    `INSERT INTO app_user (kind, role, username, email, name, password_hash) VALUES ('password', $1, $2, $3, $4, $5)`,
    [role, username, mail, typeof name === 'string' ? name.trim().slice(0, 128) || null : null, hash],
    'That username or email is already taken',
  )
}

async function addHeimdallUser(sub, role, note) {
  sub = checkSub(sub)
  checkRole(role)
  await insert(
    `INSERT INTO app_user (kind, role, sub, note) VALUES ('heimdall', $1, $2, $3) ON CONFLICT (sub) DO NOTHING`,
    [role, sub, typeof note === 'string' ? note.trim().slice(0, 128) || null : null],
    'That Heimdall user is already in Falcon',
  )
}

/** Sets a new password, unlocks the login and signs it out everywhere. Password logins only. */
async function setPassword(id, password) {
  checkPassword(password)
  const hash = await bcrypt.hash(password, BCRYPT_COST)
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const res = await client.query(`UPDATE app_user SET password_hash = $2, failed_logins = 0, locked_until = NULL WHERE id = $1 AND kind = 'password'`, [id, hash])
    if (res.rowCount === 0) throw new HttpError(404, 'No such password login (Heimdall accounts change their password at Heimdall)')
    await client.query('DELETE FROM login_session WHERE user_id = $1', [id])
    await client.query('COMMIT')
  } catch (e) {
    await client.query('ROLLBACK')
    throw e
  } finally {
    client.release()
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const checkId = (id) => {
  if (!UUID.test(id ?? '')) throw new HttpError(404, 'No such user')
  return id
}

/** Runs a change that may take away an admin; the table lock makes two such changes take turns. */
async function keepingAnAdmin(id, change) {
  checkId(id)
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('LOCK TABLE app_user IN SHARE ROW EXCLUSIVE MODE')
    const { rows } = await client.query('SELECT role FROM app_user WHERE id = $1', [id])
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

async function setRole(id, role) {
  checkRole(role)
  await keepingAnAdmin(id, async (client, current, admins) => {
    if (current === 'admin' && role === 'viewer' && admins <= 1) throw new HttpError(409, NEED_ADMIN)
    await client.query('UPDATE app_user SET role = $2 WHERE id = $1', [id, role])
  })
}

async function deleteUser(id) {
  await keepingAnAdmin(id, async (client, current, admins) => {
    if (current === 'admin' && admins <= 1) throw new HttpError(409, NEED_ADMIN)
    await client.query('DELETE FROM app_user WHERE id = $1', [id]) // sessions go with it (ON DELETE CASCADE)
  })
}

/**
 * Creates the configured password logins (FALCON_ADMIN_PASSWORD, FALCON_VIEWER_PASSWORD) and adds the Heimdall
 * accounts in FALCON_ADMINS / FALCON_VIEWERS, when Falcon does not have them yet. An existing user is never changed
 * here: passwords and roles are changed in the UI. Falcon will not start without any admin.
 */
export async function seedUsers() {
  const a = config.auth
  for (const [username, password, role] of [
    [a.adminUsername, a.adminPassword, 'admin'],
    [a.viewerUsername, a.viewerPassword, 'viewer'],
  ]) {
    if (!password) continue
    const { rowCount } = await pool.query(`SELECT 1 FROM app_user WHERE kind = 'password' AND lower(username) = lower($1)`, [username])
    if (rowCount) continue
    await createPasswordUser({ username, password, role })
    console.log(`Created the ${role} login '${username}'`)
  }
  for (const [subs, role] of [
    [a.admins, 'admin'],
    [a.viewers, 'viewer'],
  ]) {
    for (const raw of subs) {
      const sub = checkSub(raw)
      const res = await pool.query(
        `INSERT INTO app_user (kind, role, sub, note) VALUES ('heimdall', $1, $2, $3) ON CONFLICT (sub) DO NOTHING`,
        [role, sub, `from FALCON_${role.toUpperCase()}S`],
      )
      if (res.rowCount) console.log(`Added Heimdall user ${sub} as ${role}`)
    }
  }
  const n = Number((await pool.query("SELECT count(*) AS n FROM app_user WHERE role = 'admin'")).rows[0].n)
  if (n === 0) throw new Error('No Falcon admin yet: set FALCON_ADMIN_PASSWORD (a password login) or FALCON_ADMINS (a Heimdall account\'s sub)')
  if (!heimdallEnabled()) console.warn('FALCON_OIDC_CLIENT_SECRET is not set: "Sign in with Heimdall" is off, only password logins work')
  if (a.devLogin) console.warn('FALCON_DEV_LOGIN is on: the sign-in page shows the seeded logins with their passwords. Development only!')
}

// ---- Sessions ---------------------------------------------------------------------------------------------------

const idleMs = () => config.auth.sessionIdleMinutes * 60_000
const maxMs = () => config.auth.sessionMaxHours * 3_600_000

/** Starts a session and returns the token for the cookie. Also clears out expired sessions. */
async function createSession(userId, idToken = null) {
  const t = token(32)
  await pool.query(
    `DELETE FROM login_session WHERE last_seen < now() - make_interval(secs => $1) OR created_at < now() - make_interval(secs => $2)`,
    [idleMs() / 1000, maxMs() / 1000],
  )
  await pool.query('INSERT INTO login_session (token_hash, user_id, id_token) VALUES ($1, $2, $3)', [sha256(t), userId, idToken])
  return t
}

async function lookupSession(t) {
  const { rows } = await pool.query(
    `SELECT s.token_hash, u.id, u.kind, u.role, u.username, u.name, u.email, u.sub,
            s.last_seen < now() - make_interval(secs => $2) OR s.created_at < now() - make_interval(secs => $3) AS expired,
            s.last_seen < now() - interval '60 seconds' AS stale
     FROM login_session s JOIN app_user u ON u.id = s.user_id WHERE s.token_hash = $1`,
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
  return { id: s.id, kind: s.kind, role: s.role, username: s.username ?? s.sub, name: s.name, email: s.email, sub: s.sub }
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

const PUBLIC = new Set([
  'GET /auth/csrf',
  'GET /auth/options',
  'GET /auth/challenge',
  'GET /auth/dev-accounts',
  'POST /auth/login',
  'GET /auth/heimdall',
  'GET /auth/callback',
  'POST /auth/logout',
  'GET /auth/heimdall-logout',
])

/**
 * Who may call what, for everything under /api. Sign-in endpoints are public. Everything else needs a signed-in user:
 * viewers may read (GET) and change their own password, changes and user management need an admin. Every change also
 * needs the CSRF header that matches the XSRF-TOKEN cookie (double submit), sign-in included.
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
  if (!req.cookieJar[CSRF_COOKIE]) res.cookie(CSRF_COOKIE, token(32), { sameSite: 'strict', path: '/', secure: secure(req) })
  res.status(204).end()
})

/**
 * What the sign-in page offers: the password form always, the Heimdall button when Falcon has a client secret, and
 * after signing out of Falcon who may still be signed in at Heimdall (heimdallSession), to offer signing out there too.
 */
authApi.get('/auth/options', (req, res) => {
  const hint = req.cookieJar[HEIMDALL_HINT_COOKIE]
  const name = hint ? usernameIn(hint) : null
  res.json({ password: true, heimdall: heimdallEnabled(), heimdallSession: name ? { username: name } : null })
})

/** preferred_username from an ID token Falcon checked at sign-in (display only: no decision is made on it). */
function usernameIn(idToken) {
  try {
    const claims = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString('utf8'))
    return str(claims.preferred_username, 64) ?? str(claims.email, 254)
  } catch {
    return null
  }
}

function setHint(req, res, idToken) {
  // As long as a Heimdall session lasts by default (60 minutes); after that it has most likely ended there anyway.
  res.cookie(HEIMDALL_HINT_COOKIE, idToken, { httpOnly: true, secure: secure(req), sameSite: 'strict', path: HINT_PATH, maxAge: 3_600_000 })
}

const clearHint = (res) => res.clearCookie(HEIMDALL_HINT_COOKIE, { path: HINT_PATH })

// ---- Password sign-in --------------------------------------------------------------------------------------------

/** RSA public key + single-use nonce; the browser encrypts nonce + "\n" + password with them. */
authApi.get('/auth/challenge', (_req, res) => res.json(challenge()))

/** Development only (FALCON_DEV_LOGIN=true): the seeded password logins with their passwords, while those still match. */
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

/** `login` is a username or the email of a password login. */
authApi.post('/auth/login', async (req, res) => {
  const { login, username, credential, password } = req.body ?? {}
  refusePlainText(password)
  const [secret] = open(credential)
  const user = await verify(login ?? username, secret)
  if (!user) throw new HttpError(401, 'Wrong username, email or password, or the account is locked for a while after too many tries')
  setSessionCookie(req, res, await createSession(user.id), maxMs())
  clearHint(res)
  res.json(await lookupSessionUser(user.id))
})

async function lookupSessionUser(id) {
  const { rows } = await pool.query('SELECT id, kind, role, username, name, email, sub FROM app_user WHERE id = $1', [id])
  return { ...rows[0], heimdall: config.oidc.issuer }
}

/** Changes your own password (password logins) and signs you out on every other device. */
authApi.post('/auth/password', async (req, res) => {
  if (req.user.kind !== 'password') throw new HttpError(409, 'You signed in with Heimdall: change your password there')
  const { current, next, currentPassword, newPassword } = req.body ?? {}
  refusePlainText(currentPassword, newPassword)
  const [oldPw, newPw] = open(current, next)
  if (!(await verify(req.user.username, oldPw))) throw new HttpError(403, 'Current password is wrong')
  await setPassword(req.user.id, newPw)
  // setPassword signed the user out everywhere; this browser asked for the change, so give it a new session.
  setSessionCookie(req, res, await createSession(req.user.id), maxMs())
  res.status(204).end()
})

// ---- Heimdall sign-in --------------------------------------------------------------------------------------------

/** Back to the sign-in page with a message (and, for an account Falcon does not know, its id to pass to an admin). */
function backToSignIn(res, error, sub) {
  const q = new URLSearchParams({ signin: error })
  if (sub) q.set('sub', sub)
  res.redirect(303, `/?${q}`)
}

/** Sends the browser to Heimdall. The state is also bound to this browser by a short-lived cookie (login CSRF). */
authApi.get('/auth/heimdall', async (req, res) => {
  if (!heimdallEnabled()) return backToSignIn(res, 'unavailable')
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
  // Only Heimdall accounts Falcon knows get in; their name and email are refreshed from Heimdall at every sign-in.
  const { rows } = await pool.query(
    `UPDATE app_user SET username = $2, name = $3, email = $4, last_login_at = now() WHERE kind = 'heimdall' AND sub = $1 RETURNING id`,
    [claims.sub, str(claims.preferred_username, 64), str(claims.name, 128), str(claims.email, 254)],
  )
  if (!rows[0]) {
    console.log(`sign-in refused: Heimdall user ${claims.sub} (${claims.preferred_username ?? '?'}) is not in Falcon`)
    return backToSignIn(res, 'not-allowed', claims.sub)
  }
  setSessionCookie(req, res, await createSession(rows[0].id, idToken), maxMs())
  clearHint(res)
  res.redirect(303, '/')
})

const str = (v, max) => (typeof v === 'string' && v ? v.slice(0, max) : null)

/**
 * Signs out of Falcon only, like apps that use "Sign in with Google": the Heimdall session stays, so other apps and
 * Heimdall itself keep working. After a Heimdall sign-in the answer names that account, and the sign-in page offers
 * "Sign out of Heimdall too" (GET /auth/heimdall-logout) for shared computers.
 */
authApi.post('/auth/logout', async (req, res) => {
  const t = req.cookieJar[SESSION_COOKIE]
  let idToken = null
  if (t) {
    const { rows } = await pool.query('DELETE FROM login_session WHERE token_hash = $1 RETURNING id_token', [sha256(t)])
    idToken = rows[0]?.id_token ?? null
  }
  setSessionCookie(req, res, '', 0)
  if (idToken) setHint(req, res, idToken)
  const name = idToken ? usernameIn(idToken) : null
  res.json({ heimdallSession: name ? { username: name } : null })
})

/** "Sign out of Heimdall too": Heimdall's end-session endpoint, which ends its session and sends the browser back. */
authApi.get('/auth/heimdall-logout', async (req, res) => {
  const idToken = req.cookieJar[HEIMDALL_HINT_COOKIE]
  clearHint(res)
  let url = config.oidc.issuer
  if (idToken) {
    try {
      url = await logoutUrl(idToken)
    } catch (e) {
      console.error(`sign-out at Heimdall: ${e.message}`)
    }
  }
  res.redirect(303, url)
})

authApi.get('/auth/me', (req, res) => res.json({ ...req.user, heimdall: config.oidc.issuer }))

// ---- Users (admin) -----------------------------------------------------------------------------------------------

authApi.get('/users', async (_req, res) => {
  const { rows } = await pool.query('SELECT * FROM app_user ORDER BY kind DESC, lower(coalesce(username, sub)), created_at')
  res.json(rows.map(view))
})

/** {kind: "password", username, email?, name?, credential, role} or {kind: "heimdall", sub, note?, role}. */
authApi.post('/users', async (req, res) => {
  const { kind, username, email, name, credential, password, role, sub, note } = req.body ?? {}
  if (kind === 'heimdall') await addHeimdallUser(sub, role, note)
  else {
    refusePlainText(password)
    await createPasswordUser({ username, email: email || null, name, password: open(credential)[0], role })
  }
  res.status(201).end()
})

authApi.put('/users/:id/password', async (req, res) => {
  refusePlainText(req.body?.password)
  await setPassword(checkId(req.params.id), open(req.body?.credential)[0])
  res.status(204).end()
})

authApi.put('/users/:id/role', async (req, res) => {
  await setRole(req.params.id, req.body?.role)
  res.status(204).end()
})

authApi.delete('/users/:id', async (req, res) => {
  if (req.params.id === req.user.id) throw new HttpError(409, 'You cannot remove yourself')
  await deleteUser(req.params.id)
  res.status(204).end()
})
