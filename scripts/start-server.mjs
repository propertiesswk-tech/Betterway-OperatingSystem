import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Container entrypoint: expands AWS Secrets Manager JSON (BW_SECRETS_JSON) into process.env
// without overwriting explicit overrides, then dynamically starts the Fastify v5 server
// at ../dist/server/index.mjs.

/**
 * @param {string | undefined} raw
 * @param {Record<string, string | undefined>} targetEnv
 * @returns {{ hydratedKeys: string[] }}
 */
export function hydrateSecretsFromJson(raw, targetEnv = process.env) {
  const hydratedKeys = []
  if (!raw || !raw.trim()) return { hydratedKeys }

  const parsed = JSON.parse(raw)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('BW_SECRETS_JSON must decode to a JSON object of key/value pairs')
  }

  for (const [key, value] of Object.entries(parsed)) {
    if (targetEnv[key] === undefined && value !== null && value !== '') {
      targetEnv[key] = typeof value === 'object' ? JSON.stringify(value) : String(value)
      hydratedKeys.push(key)
    }
  }
  return { hydratedKeys }
}

const isMain =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMain) {
  let hydratedKeys = []
  try {
    ;({ hydratedKeys } = hydrateSecretsFromJson(process.env.BW_SECRETS_JSON, process.env))
  } catch {
    console.error('BW_SECRETS_JSON is not valid JSON; refusing to start without secrets.')
    process.exit(1)
  }
  delete process.env.BW_SECRETS_JSON

  if (process.env.BW_START_DRY_RUN === '1') {
    console.log(JSON.stringify({ ok: true, dryRun: true, hydratedCount: hydratedKeys.length, hydratedKeys }))
  } else {
    await import('../dist/server/index.mjs')
  }
}
