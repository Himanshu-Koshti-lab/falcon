import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { test } from 'node:test'
import { config } from '../src/config.js'
import { verifyIdToken } from '../src/oidc.js'

config.oidc.issuer = 'http://localhost:8196'
config.oidc.clientId = 'falcon'

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const other = generateKeyPairSync('rsa', { modulusLength: 2048 })
const NOW = 1_800_000_000
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')

function idToken(claims = {}, { alg = 'RS256', key = privateKey } = {}) {
  const head = b64({ alg, kid: 'k1', typ: 'JWT' })
  const body = b64({ iss: 'http://localhost:8196', aud: 'falcon', sub: 'u-1', nonce: 'n-1', iat: NOW, exp: NOW + 600, ...claims })
  return `${head}.${body}.${sign('RSA-SHA256', Buffer.from(`${head}.${body}`), key).toString('base64url')}`
}
const check = (t, nonce = 'n-1') => verifyIdToken(t, nonce, NOW, async () => publicKey)

test('accepts a token Heimdall signed for Falcon with this nonce', async () => {
  const claims = await check(idToken({ preferred_username: 'rhea.winter' }))
  assert.equal(claims.sub, 'u-1')
  assert.equal(claims.preferred_username, 'rhea.winter')
  assert.equal((await check(idToken({ aud: ['falcon'] }))).sub, 'u-1')
})

test('refuses a token signed by another key', async () => {
  await assert.rejects(check(idToken({}, { key: other.privateKey })), /signature/)
})

test('refuses a tampered payload', async () => {
  const [h, , s] = idToken().split('.')
  await assert.rejects(check(`${h}.${b64({ iss: 'http://localhost:8196', aud: 'falcon', sub: 'admin', nonce: 'n-1', exp: NOW + 600 })}.${s}`), /signature/)
})

test('refuses alg none / HS256', async () => {
  await assert.rejects(check(idToken({}, { alg: 'none' })), /algorithm/)
  await assert.rejects(check(idToken({}, { alg: 'HS256' })), /algorithm/)
})

test('refuses wrong issuer, audience, nonce, or an expired token', async () => {
  await assert.rejects(check(idToken({ iss: 'http://evil' })), /issuer/)
  await assert.rejects(check(idToken({ aud: 'other-app' })), /not for Falcon/)
  await assert.rejects(check(idToken({ aud: ['falcon', 'other'], azp: 'other' })), /another app/)
  await assert.rejects(check(idToken(), 'n-2'), /nonce/)
  await assert.rejects(check(idToken({ exp: NOW - 120 })), /expired/)
})
