import { loadEnvFile } from 'node:process'
import { fileURLToPath } from 'node:url'

try {
  loadEnvFile(fileURLToPath(new URL('../../../.env', import.meta.url)))
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
}

const defaultPgPoolMax = 5
const maxPgPoolMax = 50

export function requiredEnv(name: string): string {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`Set ${name} in code/.env or the runtime environment.`)
  return value
}

export function optionalEnv(name: string): string | undefined {
  const value = process.env[name]?.trim()
  return value ? value : undefined
}

export function parseOrigin(raw: string, envName: string): string {
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new Error(`${envName} must be a valid HTTP or HTTPS origin URL.`)
  }
  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.pathname !== '/' ||
    parsed.search ||
    parsed.hash ||
    parsed.username ||
    parsed.password
  ) {
    throw new Error(`${envName} must be an HTTP or HTTPS origin without a path, query, or credentials.`)
  }
  return parsed.origin
}

export function resolveAppOrigin(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = env.APP_ORIGIN?.trim()
  if (explicit) return parseOrigin(explicit, 'APP_ORIGIN')

  const vercelUrl = env.VERCEL_URL?.trim()
  if (vercelUrl) {
    const candidate = /^https?:\/\//i.test(vercelUrl) ? vercelUrl : `https://${vercelUrl}`
    return parseOrigin(candidate, 'VERCEL_URL')
  }

  throw new Error('Set APP_ORIGIN in code/.env or the runtime environment.')
}

export function resolveDirectDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const direct = env.DATABASE_URL_DIRECT?.trim()
  if (direct) return direct
  const pooled = env.DATABASE_URL?.trim()
  if (pooled) return pooled
  throw new Error('Set DATABASE_URL_DIRECT or DATABASE_URL in code/.env or the runtime environment.')
}

export function resolvePgPoolMax(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.PG_POOL_MAX?.trim()
  if (!raw) return defaultPgPoolMax
  const parsed = Number(raw)
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > maxPgPoolMax) {
    throw new Error(`PG_POOL_MAX must be an integer between 1 and ${maxPgPoolMax}.`)
  }
  return parsed
}

export function isApiDocsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.ENABLE_API_DOCS?.trim().toLowerCase() === 'true'
}

export function runtimeConfig(env: NodeJS.ProcessEnv = process.env) {
  const appOrigin = resolveAppOrigin(env)
  const betterAuthSecret = env.BETTER_AUTH_SECRET?.trim()
  if (!betterAuthSecret) throw new Error('Set BETTER_AUTH_SECRET in code/.env or the runtime environment.')
  const databaseUrl = env.DATABASE_URL?.trim()
  if (!databaseUrl) throw new Error('Set DATABASE_URL in code/.env or the runtime environment.')

  return {
    appOrigin,
    betterAuthSecret,
    databaseUrl,
    enableApiDocs: isApiDocsEnabled(env),
    cronSecret: env.CRON_SECRET?.trim() || undefined,
    pgPoolMax: resolvePgPoolMax(env),
  }
}

export function localServerConfig(env: NodeJS.ProcessEnv = process.env) {
  const host = env.APP_HOST?.trim()
  if (!host) throw new Error('Set APP_HOST in code/.env.')
  const rawPort = env.BACKEND_PORT?.trim()
  const port = Number(rawPort)
  if (!rawPort || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Set BACKEND_PORT to a valid TCP port in code/.env.')
  }
  const backendOrigin = parseOrigin(`http://${host}:${port}`, 'APP_HOST/BACKEND_PORT')
  return { host, port, backendOrigin }
}
