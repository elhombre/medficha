import { createHash, timingSafeEqual } from 'node:crypto'
import type { Hono } from 'hono'
import type { Database } from './db/database.js'
import type { AppEnv } from './http.js'
import { serviceUnavailable, unauthorized } from './http-error.js'
import { type AttachmentStorage, collectDeletedFiles } from './patients/attachment-storage.js'

const bearerPrefix = 'Bearer '

function secretMatches(provided: string, expected: string): boolean {
  const providedDigest = createHash('sha256').update(provided, 'utf8').digest()
  const expectedDigest = createHash('sha256').update(expected, 'utf8').digest()
  return timingSafeEqual(providedDigest, expectedDigest)
}

export function registerCronRoutes(
  app: Hono<AppEnv>,
  getDb: () => Database,
  getStorage: () => AttachmentStorage,
  getCronSecret: () => string | undefined,
) {
  app.get('/api/cron/cleanup-attachments', async c => {
    c.header('Cache-Control', 'no-store')
    const expectedSecret = getCronSecret()?.trim()
    if (!expectedSecret) {
      throw serviceUnavailable('Cron cleanup is not configured.')
    }

    const authorization = c.req.header('authorization')
    if (!authorization?.startsWith(bearerPrefix)) {
      throw unauthorized('Missing or invalid cron authorization.')
    }
    const providedToken = authorization.slice(bearerPrefix.length)
    if (!providedToken || !secretMatches(providedToken, expectedSecret)) {
      throw unauthorized('Missing or invalid cron authorization.')
    }

    const pending = await collectDeletedFiles(getDb(), getStorage())
    return c.json({ pending }, 200)
  })
}
