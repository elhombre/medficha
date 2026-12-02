import type { Hono, MiddlewareHandler } from 'hono'
import type { Database } from '../db/database.js'
import { type AppEnv, noContent, parseInput, parseUuid, readJsonBody, readRawBodyWithLimit } from '../http.js'
import { badRequest, notFound, payloadTooLarge } from '../http-error.js'
import { binaryContent, createRouteRegistrar, type OpenApiBuilder, uuidParam } from '../openapi.js'
import { type AttachmentStorage, LocalAttachmentStorage, maxAttachmentBytes } from './attachment-storage.js'
import {
  commitAttachmentUpload,
  createAttachmentUploadIntent,
  createNote,
  deleteAttachment,
  deleteNote,
  editNote,
  readAttachment,
  readAttachmentContent,
} from './note-operations.js'
import {
  attachmentCommitInput,
  attachmentResponse,
  attachmentUploadIntentInput,
  attachmentUploadIntentResponse,
  idResponse,
  noteInput,
} from './patient-write-contract.js'

const attachmentContent = binaryContent(['image/jpeg', 'image/png', 'application/pdf'])

export function registerNotesRoutes(
  app: Hono<AppEnv>,
  openapi: OpenApiBuilder,
  sessionMiddleware: MiddlewareHandler<AppEnv>,
  getDb: () => Database,
  getStorage: () => AttachmentStorage,
  getUploadSecret: () => string,
) {
  app.put('/api/attachments/local-upload/:token', async c => {
    const storage = getStorage()
    if (!(storage instanceof LocalAttachmentStorage)) {
      throw notFound('Not found.')
    }
    const token = c.req.param('token')
    const payload = storage.verifyUploadToken(token)
    const contentLengthHeader = c.req.header('content-length')
    if (contentLengthHeader !== undefined) {
      const contentLength = Number(contentLengthHeader)
      if (Number.isFinite(contentLength) && contentLength > maxAttachmentBytes) {
        throw payloadTooLarge('The uploaded file exceeds 20 MiB.')
      }
    }
    const bytes = await readRawBodyWithLimit(c.req.raw, maxAttachmentBytes)
    if (bytes.byteLength === 0) {
      throw badRequest('Upload one nonempty file within the size limit.')
    }
    if (bytes.byteLength !== payload.byteSize) {
      throw badRequest('Uploaded file size does not match the reserved upload.')
    }
    await storage.writeUploadedObject(payload.storageKey, bytes)
    c.header('Cache-Control', 'no-store')
    return noContent(c)
  })

  const route = createRouteRegistrar(app, openapi, sessionMiddleware, {
    basePath: '/api/workspaces/:workspaceId/patients/:cardId/notes',
    tags: ['Notes and attachments'],
    defaultParams: [uuidParam('workspaceId'), uuidParam('cardId')],
    defaultResponses: {
      400: { description: 'A path parameter or form value is invalid.' },
      403: { description: 'The workspace is unavailable or cannot be edited by the signed-in user.' },
      404: { description: 'The note or file is unavailable to the signed-in user.' },
    },
  })

  route(
    {
      method: 'post',
      path: '/',
      body: noteInput,
      responses: {
        201: { schema: idResponse },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const cardId = parseUuid(c.req.param('cardId'), 'cardId')
      const input = parseInput(noteInput, await readJsonBody(c))
      const created = await createNote(getDb(), c.get('actor'), workspaceId, cardId, input)
      return c.json(created, 201)
    },
  )

  route(
    {
      method: 'patch',
      path: '/:noteId',
      params: [uuidParam('noteId')],
      body: noteInput,
      responses: {
        204: { description: '' },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const cardId = parseUuid(c.req.param('cardId'), 'cardId')
      const noteId = parseUuid(c.req.param('noteId'), 'noteId')
      const input = parseInput(noteInput, await readJsonBody(c))
      await editNote(getDb(), c.get('actor'), workspaceId, cardId, noteId, input)
      return noContent(c)
    },
  )

  route(
    {
      method: 'delete',
      path: '/:noteId',
      params: [uuidParam('noteId')],
      responses: {
        204: { description: '' },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const cardId = parseUuid(c.req.param('cardId'), 'cardId')
      const noteId = parseUuid(c.req.param('noteId'), 'noteId')
      await deleteNote(getDb(), getStorage(), c.get('actor'), workspaceId, cardId, noteId)
      return noContent(c)
    },
  )

  route(
    {
      method: 'post',
      path: '/:noteId/attachments/upload-intent',
      params: [uuidParam('noteId')],
      body: attachmentUploadIntentInput,
      responses: {
        200: { schema: attachmentUploadIntentResponse },
        413: { description: 'The uploaded file exceeds 20 MiB.' },
        503: { description: 'Attachment storage is unavailable.' },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const cardId = parseUuid(c.req.param('cardId'), 'cardId')
      const noteId = parseUuid(c.req.param('noteId'), 'noteId')
      const input = parseInput(attachmentUploadIntentInput, await readJsonBody(c))
      const intent = await createAttachmentUploadIntent(
        getDb(),
        getStorage(),
        getUploadSecret(),
        c.get('actor'),
        workspaceId,
        cardId,
        noteId,
        input,
      )
      return c.json(intent, 200)
    },
  )

  route(
    {
      method: 'post',
      path: '/:noteId/attachments/commit',
      params: [uuidParam('noteId')],
      body: attachmentCommitInput,
      responses: {
        200: { schema: attachmentResponse, description: 'Attachment replaced.' },
        201: { schema: attachmentResponse, description: 'Attachment created.' },
        413: { description: 'The uploaded file exceeds 20 MiB.' },
        415: { description: 'The uploaded file is not JPEG, PNG or PDF.' },
        503: { description: 'Attachment storage is unavailable.' },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const cardId = parseUuid(c.req.param('cardId'), 'cardId')
      const noteId = parseUuid(c.req.param('noteId'), 'noteId')
      const input = parseInput(attachmentCommitInput, await readJsonBody(c))
      const result = await commitAttachmentUpload(
        getDb(),
        getStorage(),
        getUploadSecret(),
        c.get('actor'),
        workspaceId,
        cardId,
        noteId,
        input,
      )
      return c.json(result.attachment, result.replaced ? 200 : 201)
    },
  )

  route(
    {
      method: 'delete',
      path: '/:noteId/attachments/:fileId',
      params: [uuidParam('noteId'), uuidParam('fileId')],
      responses: {
        204: { description: '' },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const cardId = parseUuid(c.req.param('cardId'), 'cardId')
      const noteId = parseUuid(c.req.param('noteId'), 'noteId')
      const fileId = parseUuid(c.req.param('fileId'), 'fileId')
      await deleteAttachment(getDb(), getStorage(), c.get('actor'), workspaceId, cardId, noteId, fileId)
      return noContent(c)
    },
  )

  route(
    {
      method: 'get',
      path: '/:noteId/attachments/:fileId',
      params: [uuidParam('noteId'), uuidParam('fileId')],
      responses: {
        200: { schema: attachmentResponse },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const cardId = parseUuid(c.req.param('cardId'), 'cardId')
      const noteId = parseUuid(c.req.param('noteId'), 'noteId')
      const fileId = parseUuid(c.req.param('fileId'), 'fileId')
      const metadata = await readAttachment(getDb(), c.get('actor'), workspaceId, cardId, noteId, fileId)
      return c.json(metadata)
    },
  )

  route(
    {
      method: 'get',
      path: '/:noteId/attachments/:fileId/content',
      params: [uuidParam('noteId'), uuidParam('fileId')],
      responses: {
        200: { content: attachmentContent },
        302: { description: 'Redirect to a short-lived signed download URL.' },
        503: { description: 'Attachment storage is unavailable.' },
      },
    },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const cardId = parseUuid(c.req.param('cardId'), 'cardId')
      const noteId = parseUuid(c.req.param('noteId'), 'noteId')
      const fileId = parseUuid(c.req.param('fileId'), 'fileId')
      return readAttachmentContent(getDb(), getStorage(), c.get('actor'), workspaceId, cardId, noteId, fileId)
    },
  )
}
