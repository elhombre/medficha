import { spawnSync } from 'node:child_process'
import { loadEnvFile } from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const codeRoot = fileURLToPath(new URL('../', import.meta.url))
const envFilePath = fileURLToPath(new URL('../.env', import.meta.url))
const allowedLocalHosts = new Set(['127.0.0.1', 'localhost'])

export function parseLocalPostgresEnv(databaseUrl) {
  const raw = databaseUrl?.trim()
  if (!raw) {
    throw new Error('Set DATABASE_URL in code/.env.')
  }

  let parsed
  try {
    parsed = new URL(raw)
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL connection URL.')
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('DATABASE_URL must use the postgres:// or postgresql:// scheme.')
  }

  const host = parsed.hostname.toLowerCase()
  if (!allowedLocalHosts.has(host)) {
    throw new Error(
      `Refusing to manage local Docker PostgreSQL because DATABASE_URL points to a non-local host ("${host}"). Use 127.0.0.1 or localhost.`,
    )
  }

  const user = decodeURIComponent(parsed.username)
  const password = decodeURIComponent(parsed.password)
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''))
  const portRaw = parsed.port || '5432'
  const port = Number(portRaw)

  if (!user) throw new Error('DATABASE_URL must include a PostgreSQL username.')
  if (!password) throw new Error('DATABASE_URL must include a PostgreSQL password.')
  if (!dbName || dbName.includes('/')) throw new Error('DATABASE_URL must include a valid database name.')
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('DATABASE_URL must include a valid TCP port.')
  }

  return {
    POSTGRES_DB: dbName,
    POSTGRES_USER: user,
    POSTGRES_PASSWORD: password,
    POSTGRES_PORT: String(port),
  }
}

function run() {
  const action = process.argv[2]
  if (action !== 'up' && action !== 'down') {
    console.error('Usage: node conf/services.mjs <up|down>')
    process.exit(1)
  }

  try {
    loadEnvFile(envFilePath)
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }

  const pgEnv = parseLocalPostgresEnv(process.env.DATABASE_URL)
  const composeArgs =
    action === 'up'
      ? ['compose', '--project-name', 'medficha-dev', '-f', 'conf/compose.dev.yaml', 'up', '-d', '--wait']
      : ['compose', '--project-name', 'medficha-dev', '-f', 'conf/compose.dev.yaml', 'down']

  const result = spawnSync('docker', composeArgs, {
    cwd: codeRoot,
    stdio: 'inherit',
    env: {
      ...process.env,
      ...pgEnv,
    },
  })

  if (result.error) {
    console.error(`Failed to execute docker compose: ${result.error.message}`)
    process.exit(1)
  }
  process.exit(result.status ?? 1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    run()
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Failed to manage local services.')
    process.exit(1)
  }
}
