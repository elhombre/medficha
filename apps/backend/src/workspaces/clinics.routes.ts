import { asc, eq } from 'drizzle-orm'
import type { Hono, MiddlewareHandler } from 'hono'
import { z } from 'zod'
import type { Database } from '../db/database.js'
import { clinic } from '../db/schema.js'
import { type AppEnv, parseInput, parseUuid, readJsonBody } from '../http.js'
import { conflict, forbidden, notFound } from '../http-error.js'
import { createRouteRegistrar, type OpenApiBuilder, uuidParam } from '../openapi.js'
import { requireRegistryAdmin } from './registry-access.js'

const clinicName = z.string().trim().min(1).max(200)
const clinicInput = z.strictObject({ name: clinicName })
const clinicUpdate = clinicInput.extend({ archived: z.boolean() })
const clinicResponse = z.object({ id: z.uuid(), name: z.string(), archived: z.boolean() })

function nameConflict(error?: unknown): never {
  if (error !== undefined) {
    const cause = (error as { cause?: { code?: string; constraint?: string } }).cause
    if (cause?.code !== '23505' || cause.constraint !== 'clinic_name_key') throw error
  }
  throw conflict({
    statusCode: 409,
    code: 'clinic_name_conflict',
    message: 'A clinic with this name already exists.',
  })
}

export function registerClinicsRoutes(
  app: Hono<AppEnv>,
  openapi: OpenApiBuilder,
  sessionMiddleware: MiddlewareHandler<AppEnv>,
  getDb: () => Database,
) {
  const route = createRouteRegistrar(app, openapi, sessionMiddleware, {
    basePath: '/api/clinics',
    tags: ['Clinics'],
    defaultResponses: {
      403: { description: 'The signed-in user lacks permission for this clinic operation.' },
    },
  })

  route(
    {
      method: 'get',
      path: '/',
      responses: {
        200: { schema: z.array(clinicResponse) },
      },
    },
    async c => {
      const actor = c.get('actor')
      const account = c.get('account')
      if (actor.role !== 'doctor') throw forbidden('The clinic directory is available to doctors.')
      const rows = await getDb()
        .select()
        .from(clinic)
        .where(account.isRegistryAdmin ? undefined : eq(clinic.archived, false))
        .orderBy(asc(clinic.archived), asc(clinic.name), asc(clinic.id))
      return c.json(rows)
    },
  )

  route(
    {
      method: 'post',
      path: '/',
      body: clinicInput,
      responses: {
        201: { schema: clinicResponse },
        400: { description: 'The clinic name is invalid.' },
        409: { description: 'The clinic name already exists.' },
      },
    },
    async c => {
      const input = parseInput(clinicInput, await readJsonBody(c))
      const created = await getDb().transaction(async tx => {
        await requireRegistryAdmin(tx, c.get('actor'))
        const [row] = await tx.insert(clinic).values(input).onConflictDoNothing({ target: clinic.name }).returning()
        return row ?? nameConflict()
      })
      return c.json(created, 201)
    },
  )

  route(
    {
      method: 'patch',
      path: '/:id',
      params: [uuidParam('id')],
      body: clinicUpdate,
      responses: {
        200: { schema: clinicResponse },
        400: { description: 'The clinic fields are invalid.' },
        404: { description: 'This clinic is unavailable.' },
        409: { description: 'The clinic name already exists.' },
      },
    },
    async c => {
      const id = parseUuid(c.req.param('id'), 'id')
      const input = parseInput(clinicUpdate, await readJsonBody(c))
      const updated = await getDb().transaction(async tx => {
        await requireRegistryAdmin(tx, c.get('actor'))
        const [row] = await tx
          .update(clinic)
          .set(input)
          .where(eq(clinic.id, id))
          .returning()
          .catch(error => nameConflict(error))
        if (!row) throw notFound('This clinic is unavailable.')
        return row
      })
      return c.json(updated)
    },
  )
}
