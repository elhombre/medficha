import type { Hono, MiddlewareHandler } from 'hono'
import type { Database } from '../db/database.js'
import { type AppEnv, parseInput, parseUuid, readJsonBody } from '../http.js'
import { createRouteRegistrar, type OpenApiBuilder, uuidParam } from '../openapi.js'
import {
  idResponse,
  ownPeopleResponse,
  peopleResponse,
  peopleSearch,
  personEditorResponse,
  personInput,
  registryPersonEditInput,
} from './patient-write-contract.js'
import { editPerson, matchPeople, readPerson, searchOwnPeople, searchPeople } from './person-operations.js'

export function registerPeopleRoutes(
  app: Hono<AppEnv>,
  openapi: OpenApiBuilder,
  sessionMiddleware: MiddlewareHandler<AppEnv>,
  getDb: () => Database,
) {
  const workspacePeople = createRouteRegistrar(app, openapi, sessionMiddleware, {
    basePath: '/api/workspaces/:workspaceId/people',
    tags: ['People'],
    defaultParams: [uuidParam('workspaceId')],
    defaultResponses: {
      400: { description: 'Check the lookup fields.' },
      403: { description: 'Only the workspace owner can select people through this route.' },
    },
  })

  workspacePeople(
    {
      method: 'get',
      path: '/',
      query: peopleSearch,
      responses: {
        200: { schema: ownPeopleResponse },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const { search } = parseInput(peopleSearch, c.req.query())
      const rows = await searchOwnPeople(getDb(), c.get('actor'), workspaceId, search)
      return c.json(rows)
    },
  )

  workspacePeople(
    {
      method: 'post',
      path: '/matches',
      body: personInput,
      responses: {
        200: { schema: peopleResponse },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const input = parseInput(personInput, await readJsonBody(c))
      const rows = await matchPeople(getDb(), c.get('actor'), workspaceId, input)
      return c.json(rows)
    },
  )

  const people = createRouteRegistrar(app, openapi, sessionMiddleware, {
    basePath: '/api/people',
    tags: ['People'],
    defaultResponses: {
      400: { description: 'Check the person fields.' },
      403: { description: 'The person editor permission is required.' },
      404: { description: 'The person is unavailable.' },
    },
  })

  people(
    {
      method: 'get',
      path: '/',
      query: peopleSearch,
      responses: {
        200: { schema: peopleResponse },
      },
    },
    async c => {
      const { search } = parseInput(peopleSearch, c.req.query())
      const rows = await searchPeople(getDb(), c.get('actor'), search)
      return c.json(rows)
    },
  )

  people(
    {
      method: 'get',
      path: '/:personId',
      params: [uuidParam('personId')],
      responses: {
        200: { schema: personEditorResponse },
      },
    },
    async c => {
      const personId = parseUuid(c.req.param('personId'), 'personId')
      const person = await readPerson(getDb(), c.get('actor'), personId)
      return c.json(person)
    },
  )

  people(
    {
      method: 'patch',
      path: '/:personId',
      params: [uuidParam('personId')],
      body: registryPersonEditInput,
      responses: {
        200: { schema: idResponse },
      },
    },
    async c => {
      const personId = parseUuid(c.req.param('personId'), 'personId')
      const input = parseInput(registryPersonEditInput, await readJsonBody(c))
      const result = await editPerson(getDb(), c.get('actor'), personId, input)
      return c.json(result)
    },
  )
}
