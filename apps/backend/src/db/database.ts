import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import { requiredEnv, resolveDirectDatabaseUrl, resolvePgPoolMax } from '../env.js'
import * as obgynSchema from '../specialties/obgyn/schema.js'
import * as schema from './schema.js'

const defaultIdleTimeoutMs = 10_000
const defaultConnectionTimeoutMs = 10_000

export type ConnectDatabaseOptions = {
  connectionString?: string
  direct?: boolean
  max?: number
  idleTimeoutMillis?: number
  connectionTimeoutMillis?: number
}

export function connectDatabase(options: ConnectDatabaseOptions = {}) {
  const connectionString =
    options.connectionString ?? (options.direct ? resolveDirectDatabaseUrl() : requiredEnv('DATABASE_URL'))
  const pool = new Pool({
    connectionString,
    max: options.max ?? resolvePgPoolMax(),
    idleTimeoutMillis: options.idleTimeoutMillis ?? defaultIdleTimeoutMs,
    connectionTimeoutMillis: options.connectionTimeoutMillis ?? defaultConnectionTimeoutMs,
    allowExitOnIdle: true,
  })
  pool.on('error', () => console.error('An idle database connection was lost.'))
  return drizzle(pool, { schema: { ...schema, ...obgynSchema } })
}

export type Database = ReturnType<typeof connectDatabase>
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0]
