import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

/**
 * Secrets that vault-agent read from Vault Manager before Falcon started: one file per key in FALCON_SECRETS_DIR
 * (deploy/components/vault-agent). Each becomes an environment variable of the same name and wins over one already set.
 * Without FALCON_SECRETS_DIR nothing happens. A directory that cannot be read stops the start.
 */
export function loadSecretFiles(env = process.env) {
  const dir = env.FALCON_SECRETS_DIR
  if (!dir) return []
  const files = readdirSync(dir, { withFileTypes: true }).filter((f) => f.isFile()).map((f) => f.name).sort()
  for (const name of files) env[name] = readFileSync(path.join(dir, name), 'utf8')
  return files
}
