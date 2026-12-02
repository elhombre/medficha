import { serve } from '@hono/node-server'
import { createApp } from './app.js'
import { configureAuth } from './auth.js'
import { connectDatabase } from './db/database.js'
import { localServerConfig, runtimeConfig } from './env.js'
import { cleanDeletedFiles, createAttachmentStorage } from './patients/attachment-storage.js'

const runtime = runtimeConfig()
const serverSettings = localServerConfig()
const allowedOrigins = [...new Set([runtime.appOrigin, serverSettings.backendOrigin])]

const db = connectDatabase({
  connectionString: runtime.databaseUrl,
  max: runtime.pgPoolMax,
})
const auth = configureAuth(db, {
  appOrigin: runtime.appOrigin,
  trustedOrigins: allowedOrigins,
  secret: runtime.betterAuthSecret,
})
const storage = createAttachmentStorage({
  uploadSecret: runtime.betterAuthSecret,
})
const { app } = createApp({
  db,
  auth,
  storage,
  uploadSecret: runtime.betterAuthSecret,
  allowedOrigins,
  enableApiDocs: runtime.enableApiDocs,
  cronSecret: runtime.cronSecret,
})

const server = serve({
  fetch: app.fetch,
  hostname: serverSettings.host,
  port: serverSettings.port,
})

const cleanup = () => cleanDeletedFiles(db, storage)
void cleanup()
const cleanupTimer = setInterval(() => void cleanup(), 60_000)
cleanupTimer.unref()

let shuttingDown = false
async function shutdown() {
  if (shuttingDown) return
  shuttingDown = true
  clearInterval(cleanupTimer)
  await new Promise<void>(resolve => {
    server.close(() => resolve())
  })
  await db.$client.end()
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void shutdown().then(
      () => process.exit(0),
      () => process.exit(1),
    )
  })
}
