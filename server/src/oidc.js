// "Sign in with Heimdall": OpenID Connect authorization code flow with PKCE, Falcon as a confidential client.
// No dependencies: discovery, the token request and the ID token check (RS256 against Heimdall's JWKS) use fetch and
// node:crypto.
//
// Two addresses for Heimdall: the issuer is what browsers use and what every token's "iss" says (in kind:
// http://localhost:8196, the port-forward); the back channel (token, keys) may go to another address of the same
// server (in kind: the Service, since a pod cannot reach the laptop's localhost).
import { createHash, createPublicKey, randomBytes, timingSafeEqual, verify } from 'node:crypto'
import { config } from './config.js'

const b64url = (buf) => Buffer.from(buf).toString('base64url')
const random = (bytes = 32) => randomBytes(bytes).toString('base64url')
const LOGIN_SECONDS = 600 // a sign-in must come back from Heimdall within 10 minutes
const CLOCK_SKEW_SECONDS = 60

let discovery = null // { fetchedAt, doc }
let jwks = null // { fetchedAt, keys: Map kid → KeyObject }

function backChannel(url) {
  const { issuer, backChannelUrl } = config.oidc
  return backChannelUrl && url.startsWith(issuer) ? backChannelUrl + url.slice(issuer.length) : url
}

async function getJson(url, init) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) })
  const text = await res.text()
  let body
  try {
    body = JSON.parse(text)
  } catch {
    body = null
  }
  if (!res.ok) {
    const why = body?.error_description || body?.error || text.slice(0, 200)
    throw new Error(`Heimdall answered ${res.status} for ${new URL(url).pathname}: ${why}`)
  }
  return body
}

/** Heimdall's discovery document, cached for an hour. */
export async function metadata() {
  if (discovery && Date.now() - discovery.fetchedAt < 3_600_000) return discovery.doc
  const { issuer } = config.oidc
  const doc = await getJson(backChannel(`${issuer}/.well-known/openid-configuration`))
  if (doc.issuer !== issuer) throw new Error(`Heimdall's issuer is ${doc.issuer}, Falcon expects ${issuer} (HEIMDALL_ISSUER)`)
  discovery = { fetchedAt: Date.now(), doc }
  return doc
}

async function signingKey(kid) {
  const age = jwks ? Date.now() - jwks.fetchedAt : Infinity
  // Refetch when the cache is an hour old, or when the kid is unknown (Heimdall may have a new key; once a minute).
  if (age > 3_600_000 || (!jwks.keys.has(kid) && age > 60_000)) {
    const { jwks_uri } = await metadata()
    const { keys = [] } = await getJson(backChannel(jwks_uri))
    const map = new Map()
    for (const k of keys) if (k.kty === 'RSA' && (!k.use || k.use === 'sig')) map.set(k.kid, createPublicKey({ key: k, format: 'jwk' }))
    jwks = { fetchedAt: Date.now(), keys: map }
  }
  const key = jwks.keys.get(kid)
  if (!key) throw new Error('The ID token is signed with a key Heimdall does not publish')
  return key
}

const same = (a, b) => {
  const x = Buffer.from(String(a ?? ''))
  const y = Buffer.from(String(b ?? ''))
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y)
}

/** Checks an ID token: RS256 signature by Heimdall, issuer, audience, expiry and the nonce of this sign-in. */
export async function verifyIdToken(idToken, nonce, now = Date.now() / 1000, keyFor = signingKey) {
  const parts = typeof idToken === 'string' ? idToken.split('.') : []
  if (parts.length !== 3) throw new Error('Malformed ID token')
  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'))
  if (header.alg !== 'RS256') throw new Error(`ID token algorithm ${header.alg} is not accepted`)
  const key = await keyFor(header.kid)
  const ok = verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], 'base64url'))
  if (!ok) throw new Error('ID token signature does not verify')
  const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'))
  const { issuer, clientId } = config.oidc
  if (claims.iss !== issuer) throw new Error(`ID token issuer ${claims.iss} is not ${issuer}`)
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud]
  if (!aud.includes(clientId)) throw new Error('ID token is not for Falcon')
  if (aud.length > 1 && claims.azp !== clientId) throw new Error('ID token was issued to another app')
  if (typeof claims.exp !== 'number' || claims.exp + CLOCK_SKEW_SECONDS < now) throw new Error('ID token expired')
  if (typeof claims.iat === 'number' && claims.iat - CLOCK_SKEW_SECONDS > now) throw new Error('ID token issued in the future')
  if (!same(claims.nonce, nonce)) throw new Error('ID token nonce does not match this sign-in')
  if (typeof claims.sub !== 'string' || !claims.sub) throw new Error('ID token without sub')
  return claims
}

// Sign-ins on their way through Heimdall: state → { verifier, nonce, expires }. Falcon runs one replica, as for the
// rest of its in-memory state; a restart only means signing in once more.
const pending = new Map()

/** Starts a sign-in: the Heimdall URL to send the browser to, and the state to bind to the browser (cookie). */
export async function startLogin() {
  const now = Date.now()
  for (const [k, v] of pending) if (v.expires < now) pending.delete(k)
  if (pending.size > 10_000) throw new Error('Too many sign-ins at once: try again in a minute')
  const { authorization_endpoint } = await metadata()
  const state = random()
  const nonce = random()
  const verifier = random(48)
  pending.set(state, { verifier, nonce, expires: now + LOGIN_SECONDS * 1000 })
  const url = new URL(authorization_endpoint)
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: config.oidc.clientId,
    redirect_uri: redirectUri(),
    scope: 'openid profile email',
    state,
    nonce,
    code_challenge: b64url(createHash('sha256').update(verifier).digest()),
    code_challenge_method: 'S256',
  }).toString()
  return { url: url.toString(), state }
}

/** Finishes a sign-in: exchanges the code (once) and returns the checked ID token's claims and the raw ID token. */
export async function finishLogin(state, code) {
  const p = typeof state === 'string' ? pending.get(state) : undefined
  if (p) pending.delete(state)
  if (!p || p.expires < Date.now()) throw new Error('This sign-in expired or was already used: start again')
  if (typeof code !== 'string' || !code) throw new Error('Heimdall sent no authorization code')
  const { token_endpoint } = await metadata()
  const { clientId, clientSecret } = config.oidc
  const tokens = await getJson(backChannel(token_endpoint), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${Buffer.from(`${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`).toString('base64')}`,
    },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(), code_verifier: p.verifier }),
  })
  const claims = await verifyIdToken(tokens.id_token, p.nonce)
  return { claims, idToken: tokens.id_token }
}

/** Where Heimdall signs the browser out and then sends it back to Falcon. */
export async function logoutUrl(idToken) {
  const { end_session_endpoint } = await metadata()
  if (!end_session_endpoint) return '/'
  const url = new URL(end_session_endpoint)
  const params = { client_id: config.oidc.clientId, post_logout_redirect_uri: `${config.oidc.publicUrl}/` }
  if (idToken) params.id_token_hint = idToken
  url.search = new URLSearchParams(params).toString()
  return url.toString()
}

export const redirectUri = () => `${config.oidc.publicUrl}/api/auth/callback`
