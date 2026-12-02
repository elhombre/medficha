import type { Hono, MiddlewareHandler } from 'hono'
import type { Database } from '../db/database.js'
import { type AppEnv, noContent, parseInput, parseUuid, readJsonBody } from '../http.js'
import { badRequest } from '../http-error.js'
import { createRouteRegistrar, type OpenApiBuilder, uuidParam } from '../openapi.js'
import {
  createEvent,
  createObservation,
  deleteEvent,
  deleteObservation,
  deletePatient,
  editDelivery,
  editDiagnoses,
  editEvent,
  editObservation,
  restorePatient,
} from './patient-write.js'
import {
  cardConflictResponse,
  deletedCardConflictResponse,
  diagnosesInput,
  eventInput,
  existingPersonSelection,
  idResponse,
  observationInput,
  patientEditorInput,
  patientEditorResponse,
  personLink,
  pregnancyDeliveryInput,
} from './patient-write-contract.js'
import { createPatient, readPatientEditor, savePatientEditor } from './person-operations.js'

export function registerPatientEditingRoutes(
  app: Hono<AppEnv>,
  openapi: OpenApiBuilder,
  sessionMiddleware: MiddlewareHandler<AppEnv>,
  getDb: () => Database,
) {
  const patientRoute = createRouteRegistrar(app, openapi, sessionMiddleware, {
    basePath: '/api/workspaces/:workspaceId/patients',
    tags: ['Patient editing'],
    defaultParams: [uuidParam('workspaceId')],
    defaultResponses: {
      400: { description: 'A path parameter or form value is invalid.' },
      403: { description: 'The workspace cannot be edited by the signed-in user.' },
      404: { description: 'The record is unavailable in the supplied workspace and card.' },
    },
  })

  patientRoute(
    {
      method: 'post',
      path: '/',
      body: personLink,
      responses: {
        201: { schema: idResponse, description: 'The ID of the new or existing card.' },
        400: {
          description:
            'Invalid form values, a missing birth date (patient_birth_date_required), or an age below the minimum (patient_minimum_age).',
        },
        409: {
          schema: deletedCardConflictResponse,
          description: 'Restore the deleted card for this patient.',
        },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const link = parseInput(personLink, await readJsonBody(c))
      const created = await createPatient(getDb(), c.get('actor'), workspaceId, link)
      return c.json(created, 201)
    },
  )

  patientRoute(
    {
      method: 'get',
      path: '/:cardId/editing',
      params: [uuidParam('cardId')],
      responses: {
        200: { schema: patientEditorResponse },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const cardId = parseUuid(c.req.param('cardId'), 'cardId')
      const editor = await readPatientEditor(getDb(), c.get('actor'), workspaceId, cardId)
      return c.json(editor)
    },
  )

  patientRoute(
    {
      method: 'post',
      path: '/:cardId/editing/preview',
      params: [uuidParam('cardId')],
      body: existingPersonSelection,
      responses: {
        200: { schema: patientEditorResponse },
        409: { schema: cardConflictResponse },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const cardId = parseUuid(c.req.param('cardId'), 'cardId')
      const selection = parseInput(existingPersonSelection, await readJsonBody(c))
      const preview = await readPatientEditor(getDb(), c.get('actor'), workspaceId, cardId, selection)
      return c.json(preview)
    },
  )

  patientRoute(
    {
      method: 'patch',
      path: '/:cardId/editing',
      params: [uuidParam('cardId')],
      body: patientEditorInput,
      responses: {
        204: { description: '' },
        409: { description: 'The card link changed or the chosen patient already has a card here.' },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const cardId = parseUuid(c.req.param('cardId'), 'cardId')
      const input = patientEditorInput.safeParse(await readJsonBody(c))
      if (!input.success) {
        throw badRequest({
          statusCode: 400,
          code: 'patient_edit_invalid',
          fields: input.error.issues.map(issue => issue.path.join('.')),
          message: 'Check the values in the form.',
        })
      }
      await savePatientEditor(getDb(), c.get('actor'), workspaceId, cardId, input.data)
      return noContent(c)
    },
  )

  patientRoute(
    {
      method: 'delete',
      path: '/:cardId',
      params: [uuidParam('cardId')],
      responses: {
        204: { description: '' },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const cardId = parseUuid(c.req.param('cardId'), 'cardId')
      await deletePatient(getDb(), c.get('actor'), workspaceId, cardId)
      return noContent(c)
    },
  )

  patientRoute(
    {
      method: 'post',
      path: '/:cardId/restore',
      params: [uuidParam('cardId')],
      responses: {
        204: { description: '' },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const cardId = parseUuid(c.req.param('cardId'), 'cardId')
      await restorePatient(getDb(), c.get('actor'), workspaceId, cardId)
      return noContent(c)
    },
  )

  patientRoute(
    {
      method: 'post',
      path: '/:cardId/observations',
      params: [uuidParam('cardId')],
      body: observationInput,
      responses: {
        201: { schema: idResponse },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const cardId = parseUuid(c.req.param('cardId'), 'cardId')
      const input = parseInput(observationInput, await readJsonBody(c))
      const created = await createObservation(getDb(), c.get('actor'), workspaceId, cardId, input)
      return c.json(created, 201)
    },
  )

  const observationRoute = createRouteRegistrar(app, openapi, sessionMiddleware, {
    basePath: '/api/workspaces/:workspaceId/patients/:cardId/observations/:caseId',
    tags: ['Observation editing'],
    defaultParams: [uuidParam('workspaceId'), uuidParam('cardId'), uuidParam('caseId')],
    defaultResponses: {
      400: { description: 'A path parameter or form value is invalid.' },
      403: { description: 'The workspace cannot be edited by the signed-in user.' },
      404: { description: 'The observation or event is unavailable in the supplied card.' },
    },
  })

  observationRoute(
    {
      method: 'patch',
      path: '/',
      body: observationInput,
      responses: {
        204: { description: '' },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const cardId = parseUuid(c.req.param('cardId'), 'cardId')
      const caseId = parseUuid(c.req.param('caseId'), 'caseId')
      const input = parseInput(observationInput, await readJsonBody(c))
      await editObservation(getDb(), c.get('actor'), workspaceId, cardId, caseId, input)
      return noContent(c)
    },
  )

  observationRoute(
    {
      method: 'delete',
      path: '/',
      responses: {
        204: { description: '' },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const cardId = parseUuid(c.req.param('cardId'), 'cardId')
      const caseId = parseUuid(c.req.param('caseId'), 'caseId')
      await deleteObservation(getDb(), c.get('actor'), workspaceId, cardId, caseId)
      return noContent(c)
    },
  )

  observationRoute(
    {
      method: 'patch',
      path: '/diagnoses',
      body: diagnosesInput,
      responses: {
        204: { description: '' },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const cardId = parseUuid(c.req.param('cardId'), 'cardId')
      const caseId = parseUuid(c.req.param('caseId'), 'caseId')
      const input = parseInput(diagnosesInput, await readJsonBody(c))
      await editDiagnoses(getDb(), c.get('actor'), workspaceId, cardId, caseId, input)
      return noContent(c)
    },
  )

  observationRoute(
    {
      method: 'patch',
      path: '/delivery',
      body: pregnancyDeliveryInput,
      responses: {
        204: { description: '' },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const cardId = parseUuid(c.req.param('cardId'), 'cardId')
      const caseId = parseUuid(c.req.param('caseId'), 'caseId')
      const input = parseInput(pregnancyDeliveryInput, await readJsonBody(c))
      await editDelivery(getDb(), c.get('actor'), workspaceId, cardId, caseId, input)
      return noContent(c)
    },
  )

  observationRoute(
    {
      method: 'post',
      path: '/events',
      body: eventInput,
      responses: {
        201: { schema: idResponse },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const cardId = parseUuid(c.req.param('cardId'), 'cardId')
      const caseId = parseUuid(c.req.param('caseId'), 'caseId')
      const input = parseInput(eventInput, await readJsonBody(c))
      const created = await createEvent(getDb(), c.get('actor'), workspaceId, cardId, caseId, input)
      return c.json(created, 201)
    },
  )

  observationRoute(
    {
      method: 'patch',
      path: '/events/:eventId',
      params: [uuidParam('eventId')],
      body: eventInput,
      responses: {
        204: { description: '' },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const cardId = parseUuid(c.req.param('cardId'), 'cardId')
      const caseId = parseUuid(c.req.param('caseId'), 'caseId')
      const eventId = parseUuid(c.req.param('eventId'), 'eventId')
      const input = parseInput(eventInput, await readJsonBody(c))
      await editEvent(getDb(), c.get('actor'), workspaceId, cardId, caseId, eventId, input)
      return noContent(c)
    },
  )

  observationRoute(
    {
      method: 'delete',
      path: '/events/:eventId',
      params: [uuidParam('eventId')],
      responses: {
        204: { description: '' },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const cardId = parseUuid(c.req.param('cardId'), 'cardId')
      const caseId = parseUuid(c.req.param('caseId'), 'caseId')
      const eventId = parseUuid(c.req.param('eventId'), 'eventId')
      await deleteEvent(getDb(), c.get('actor'), workspaceId, cardId, caseId, eventId)
      return noContent(c)
    },
  )
}
