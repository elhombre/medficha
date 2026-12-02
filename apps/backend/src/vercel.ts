import { createApp } from './app.js'
import { configureAuth } from './auth.js'
import { connectDatabase } from './db/database.js'
import { runtimeConfig } from './env.js'
import { createAttachmentStorage } from './patients/attachment-storage.js'

let cachedApp: ReturnType<typeof createApp>['app'] | null = null

function getApp() {
  if (!cachedApp) {
    const config = runtimeConfig()
    const db = connectDatabase({
      connectionString: config.databaseUrl,
      max: config.pgPoolMax,
    })
    const auth = configureAuth(db, {
      appOrigin: config.appOrigin,
      secret: config.betterAuthSecret,
    })
    const storage = createAttachmentStorage({
      uploadSecret: config.betterAuthSecret,
    })
    cachedApp = createApp({
      db,
      auth,
      storage,
      uploadSecret: config.betterAuthSecret,
      allowedOrigins: [config.appOrigin],
      enableApiDocs: config.enableApiDocs,
      cronSecret: config.cronSecret,
    }).app
  }
  return cachedApp
}

export default {
  fetch(request: Request): Response | Promise<Response> {
    return getApp().fetch(request)
  },
}
