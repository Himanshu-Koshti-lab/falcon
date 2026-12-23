import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { loadSecretFiles } from '../src/secretFiles.js'

test('files from vault-agent become environment variables and win over existing ones', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'falcon-secrets-'))
  t.after(() => rmSync(dir, { recursive: true }))
  writeFileSync(path.join(dir, 'ERS_KEY'), 'ers_new')
  writeFileSync(path.join(dir, 'FALCON_OIDC_CLIENT_SECRET'), 'a "quoted" $value\n')
  const env = { FALCON_SECRETS_DIR: dir, ERS_KEY: 'ers_old' }
  assert.deepEqual(loadSecretFiles(env), ['ERS_KEY', 'FALCON_OIDC_CLIENT_SECRET'])
  assert.equal(env.ERS_KEY, 'ers_new')
  assert.equal(env.FALCON_OIDC_CLIENT_SECRET, 'a "quoted" $value\n')
})

test('nothing happens without FALCON_SECRETS_DIR, and a missing directory stops the start', () => {
  assert.deepEqual(loadSecretFiles({}), [])
  assert.throws(() => loadSecretFiles({ FALCON_SECRETS_DIR: '/does/not/exist' }), /ENOENT/)
})
