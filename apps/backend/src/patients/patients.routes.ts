import type { Hono, MiddlewareHandler } from 'hono'
import type { Database } from '../db/database.js'
import { type AppEnv, parseUuid } from '../http.js'
import { badRequest } from '../http-error.js'
import { createRouteRegistrar, type OpenApiBuilder, uuidParam } from '../openapi.js'
import { deletedPatientsResponse, patientListQuery, patientListResponse, patientResponse } from './patient-contract.js'
import { today } from './patient-display.js'
import { listDeletedPatients, listPatients, readPatient } from './patient-operations.js'

export function registerPatientsRoutes(
  app: Hono<AppEnv>,
  openapi: OpenApiBuilder,
  sessionMiddleware: MiddlewareHandler<AppEnv>,
  getDb: () => Database,
) {
  const route = createRouteRegistrar(app, openapi, sessionMiddleware, {
    basePath: '/api/workspaces/:workspaceId/patients',
    tags: ['Patients'],
    defaultParams: [uuidParam('workspaceId')],
    defaultResponses: {
      400: { description: 'A path or query parameter is invalid.' },
      403: { description: 'The workspace is unavailable to the signed-in user.' },
    },
  })

  route(
    {
      method: 'get',
      path: '/',
      summary: 'List patient cards in an accessible workspace',
      query: patientListQuery,
      responses: {
        200: { schema: patientListResponse },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const parsed = patientListQuery.safeParse(c.req.query())
      if (!parsed.success) throw badRequest('Check the patient list filters.')
      const list = await listPatients(getDb(), c.get('actor'), workspaceId, parsed.data, today())
      return c.json(list)
    },
  )

  route(
    {
      method: 'get',
      path: '/deleted',
      summary: 'List deleted cards in a journal owned by the signed-in doctor',
      responses: {
        200: { schema: deletedPatientsResponse },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const rows = await listDeletedPatients(getDb(), c.get('actor'), workspaceId)
      return c.json(rows)
    },
  )

  route(
    {
      method: 'get',
      path: '/:cardId',
      summary: 'Read a patient card and its observations and events',
      params: [uuidParam('cardId')],
      responses: {
        200: { schema: patientResponse },
        404: { description: 'The patient card does not belong to this workspace or does not exist.' },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const cardId = parseUuid(c.req.param('cardId'), 'cardId')
      const detail = await readPatient(getDb(), c.get('actor'), workspaceId, cardId, today())
      return c.json(detail)
    },
  )
}
