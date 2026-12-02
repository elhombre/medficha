import { eq } from 'drizzle-orm'
import type { Hono, MiddlewareHandler } from 'hono'
import { z } from 'zod'
import type { Database } from '../db/database.js'
import { roles, workspace, workspaceSelection } from '../db/schema.js'
import { type AppEnv, noContent, parseUuid, readJsonBody } from '../http.js'
import { badRequest, forbidden } from '../http-error.js'
import { createRouteRegistrar, type OpenApiBuilder, uuidParam } from '../openapi.js'
import { caseTypes, specialties, workspaceInput } from './workspace-input.js'
import { accessibleWorkspaces, createWorkspace, editWorkspace } from './workspace-operations.js'

const workspaceClinicResponse = z.object({
  id: z.uuid(),
  name: z.string(),
  archived: z.boolean(),
})

const workspaceResponse = z.object({
  id: z.uuid(),
  name: z.string(),
  clinic: workspaceClinicResponse.nullable(),
  specialty: z.enum(specialties),
  defaultCaseType: z.enum(caseTypes),
  minimumPatientAge: z.int().nonnegative(),
})

const workspaceListResponse = z.object({
  name: z.string(),
  email: z.string(),
  isRegistryAdmin: z.boolean(),
  role: z.enum(roles),
  workspaces: z.array(workspaceResponse),
  selectedWorkspaceId: z.uuid().nullable(),
})

const workspaceIdParam = uuidParam('id', 'Workspace ID.')

export function registerWorkspacesRoutes(
  app: Hono<AppEnv>,
  openapi: OpenApiBuilder,
  sessionMiddleware: MiddlewareHandler<AppEnv>,
  getDb: () => Database,
) {
  const route = createRouteRegistrar(app, openapi, sessionMiddleware, {
    basePath: '/api/workspaces',
    tags: ['Workspaces'],
  })

  route(
    {
      method: 'get',
      path: '/',
      summary: 'List workspaces available to the signed-in user',
      responses: {
        200: { schema: workspaceListResponse },
      },
    },
    async c => {
      const db = getDb()
      const actor = c.get('actor')
      const account = c.get('account')
      const workspaces = await accessibleWorkspaces(db, actor)
      const [selection] = await db.select().from(workspaceSelection).where(eq(workspaceSelection.userId, actor.id))
      const selected = workspaces.find(item => item.id === selection?.workspaceId)
      return c.json({
        ...account,
        role: actor.role,
        workspaces,
        selectedWorkspaceId: selected?.id ?? (workspaces.length === 1 ? workspaces[0].id : null),
      })
    },
  )

  route(
    {
      method: 'get',
      path: '/:id',
      summary: 'Open an accessible workspace',
      params: [workspaceIdParam],
      responses: {
        200: { schema: workspaceResponse },
        400: { description: 'The ID is not a UUID.' },
        403: { description: 'The workspace is unavailable to the signed-in user.' },
      },
    },
    async c => {
      const id = parseUuid(c.req.param('id'), 'id')
      const [item] = await accessibleWorkspaces(getDb(), c.get('actor'), id)
      if (!item) throw forbidden('This workspace is unavailable.')
      return c.json(item)
    },
  )

  route(
    {
      method: 'post',
      path: '/',
      summary: 'Create a workspace for the signed-in doctor',
      body: workspaceInput,
      responses: {
        201: { schema: workspaceResponse },
        400: { description: 'The workspace fields are invalid.' },
        403: { description: 'Only doctors can create workspaces.' },
      },
    },
    async c => {
      const actor = c.get('actor')
      if (actor.role !== 'doctor') throw forbidden('Only doctors can create workspaces.')
      const parsed = workspaceInput.safeParse(await readJsonBody(c))
      if (!parsed.success) throw badRequest('Check the workspace fields.')
      const created = await createWorkspace(getDb(), actor.id, parsed.data, true)
      return c.json(created, 201)
    },
  )

  route(
    {
      method: 'patch',
      path: '/:id',
      summary: 'Edit a workspace owned by the signed-in doctor',
      params: [workspaceIdParam],
      body: workspaceInput,
      responses: {
        200: { schema: workspaceResponse },
        400: { description: 'The workspace fields or clinic are invalid.' },
        403: { description: 'Only the workspace owner can edit it.' },
      },
    },
    async c => {
      const id = parseUuid(c.req.param('id'), 'id')
      const parsed = workspaceInput.safeParse(await readJsonBody(c))
      if (!parsed.success) throw badRequest('Check the workspace fields.')
      const updated = await editWorkspace(getDb(), c.get('actor'), id, parsed.data)
      return c.json(updated)
    },
  )

  route(
    {
      method: 'put',
      path: '/:id/selection',
      summary: 'Save the workspace selected by the signed-in user',
      params: [workspaceIdParam],
      responses: {
        204: { description: '' },
        400: { description: 'The ID is not a UUID.' },
        403: { description: 'The workspace is unavailable to the signed-in user.' },
      },
    },
    async c => {
      const id = parseUuid(c.req.param('id'), 'id')
      const actor = c.get('actor')
      await getDb().transaction(async tx => {
        const [item] = await accessibleWorkspaces(tx, actor, id).for('key share', { of: workspace })
        if (!item) throw forbidden('This workspace is unavailable.')
        await tx
          .insert(workspaceSelection)
          .values({ userId: actor.id, workspaceId: item.id })
          .onConflictDoUpdate({ target: workspaceSelection.userId, set: { workspaceId: item.id } })
      })
      return noContent(c)
    },
  )
}
