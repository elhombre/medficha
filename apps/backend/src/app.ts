import { swaggerUI } from '@hono/swagger-ui'
import { DrizzleQueryError } from 'drizzle-orm'
import { type Context, Hono } from 'hono'
import { cors } from 'hono/cors'
import type { Auth } from './auth.js'
import { registerCronRoutes } from './cron.routes.js'
import type { Database } from './db/database.js'
import { registerHealthRoutes } from './health.routes.js'
import type { AppEnv } from './http.js'
import { HttpError, internalServerError } from './http-error.js'
import { OpenApiBuilder } from './openapi.js'
import { type AttachmentStorage, storageUnavailable } from './patients/attachment-storage.js'
import { registerNotesRoutes } from './patients/notes.routes.js'
import { registerPatientEditingRoutes } from './patients/patient-editing.routes.js'
import { registerPatientsRoutes } from './patients/patients.routes.js'
import { registerPeopleRoutes } from './patients/people.routes.js'
import { registerReferencesRoutes } from './references/references.routes.js'
import { createSessionMiddleware } from './session.js'
import { registerClinicsRoutes } from './workspaces/clinics.routes.js'
import { registerWorkspacesRoutes } from './workspaces/workspaces.routes.js'

export type CreateAppOptions = {
  db?: Database
  auth?: Auth
  storage?: AttachmentStorage
  uploadSecret?: string
  allowedOrigins?: readonly string[]
  enableApiDocs?: boolean
  cronSecret?: string
}

export function createApp(options: CreateAppOptions = {}) {
  const app = new Hono<AppEnv>()
  const openapi = new OpenApiBuilder()

  const getDb = () => {
    if (!options.db) throw internalServerError('Database is not configured.')
    return options.db
  }

  const getAuth = () => {
    if (!options.auth) throw internalServerError('Authentication is not configured.')
    return options.auth
  }

  const getStorage = () => {
    if (!options.storage) throw internalServerError('Attachment storage is not configured.')
    return options.storage
  }

  const getUploadSecret = () => {
    const secret = (options.uploadSecret ?? process.env.BETTER_AUTH_SECRET)?.trim()
    if (!secret) throw storageUnavailable('Attachment upload signing secret is not configured.')
    return secret
  }

  const getCronSecret = () => options.cronSecret

  const allowedOrigins = [...new Set((options.allowedOrigins ?? []).filter(Boolean))]

  app.use(
    '*',
    cors({
      origin: origin => (allowedOrigins.includes(origin) ? origin : null),
      credentials: true,
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    }),
  )

  const applyCorsHeaders = (c: Context) => {
    const origin = c.req.header('origin')
    if (origin && allowedOrigins.includes(origin)) {
      c.header('Access-Control-Allow-Origin', origin)
      c.header('Access-Control-Allow-Credentials', 'true')
      c.header('Vary', 'Origin', { append: true })
    }
  }

  app.onError((error, c) => {
    applyCorsHeaders(c)
    if (error instanceof HttpError) {
      return c.json(error.body, error.status)
    }
    if (error instanceof DrizzleQueryError) {
      console.error('A database request failed.')
      return c.json({ statusCode: 500, message: 'Internal server error' }, 500)
    }
    console.error('An unexpected server error occurred.')
    return c.json({ statusCode: 500, message: 'Internal server error' }, 500)
  })

  app.notFound(c => {
    applyCorsHeaders(c)
    return c.json({ statusCode: 404, message: 'Not found.' }, 404)
  })

  const forwardAuth = async (c: Context<AppEnv>) => {
    const response = await getAuth().handler(c.req.raw)
    const headers = new Headers(response.headers)
    const origin = c.req.header('origin')
    if (origin && allowedOrigins.includes(origin)) {
      headers.set('Access-Control-Allow-Origin', origin)
      headers.set('Access-Control-Allow-Credentials', 'true')
      headers.append('Vary', 'Origin')
    }
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  }

  app.get('/api/auth/get-session', forwardAuth)
  app.post('/api/auth/sign-in/email', forwardAuth)
  app.post('/api/auth/sign-out', forwardAuth)

  const sessionMiddleware = createSessionMiddleware({ getAuth, allowedOrigins })

  registerHealthRoutes(app, openapi, sessionMiddleware)
  registerCronRoutes(app, getDb, getStorage, getCronSecret)
  registerWorkspacesRoutes(app, openapi, sessionMiddleware, getDb)
  registerClinicsRoutes(app, openapi, sessionMiddleware, getDb)
  registerReferencesRoutes(app, openapi, sessionMiddleware, getDb)
  registerPatientsRoutes(app, openapi, sessionMiddleware, getDb)
  registerPatientEditingRoutes(app, openapi, sessionMiddleware, getDb)
  registerNotesRoutes(app, openapi, sessionMiddleware, getDb, getStorage, getUploadSecret)
  registerPeopleRoutes(app, openapi, sessionMiddleware, getDb)

  const getOpenApiDocument = () => openapi.document()
  if (options.enableApiDocs === true) {
    app.get('/api/docs-json', c => c.json(getOpenApiDocument()))
    app.get('/api/docs', swaggerUI({ url: '/api/docs-json' }))
  }

  return { app, getOpenApiDocument }
}
