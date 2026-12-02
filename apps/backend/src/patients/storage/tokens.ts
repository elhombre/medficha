import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { badRequest, forbidden } from '../../http-error.js'
import { maxAttachmentBytes } from './validation.js'

export const defaultUploadTokenTtlMs = 15 * 60_000
export const defaultLocalUploadTokenTtlMs = 10 * 60_000

const uploadTokenPurpose = 'medficha.attachment-upload.v1'
const localUploadTokenPurpose = 'medficha.local-upload.v1'

const uuid = z.uuid()

const uploadTokenSchema = z.strictObject({
  storageKey: uuid,
  stagingKey: uuid.optional(),
  actorId: z.string().min(1),
  workspaceId: uuid,
  cardId: uuid,
  noteId: uuid,
  replaceFileId: uuid.nullable(),
  fileName: z.string().min(1).max(200),
  byteSize: z.int().min(1).max(maxAttachmentBytes),
  exp: z.int().positive(),
})

const localUploadTokenSchema = z.strictObject({
  storageKey: uuid,
  byteSize: z.int().min(1).max(maxAttachmentBytes),
  exp: z.int().positive(),
})

export type UploadTokenPayload = z.infer<typeof uploadTokenSchema>
export type LocalUploadTokenPayload = z.infer<typeof localUploadTokenSchema>
export type UploadTokenScope = {
  actorId: string
  workspaceId: string
  cardId: string
  noteId: string
}

function signPayload(purpose: string, payload: object, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  const signature = createHmac('sha256', secret).update(`${purpose}.${encoded}`).digest('base64url')
  return `${encoded}.${signature}`
}

function verifySignedPayload<Schema extends z.ZodType>(
  purpose: string,
  token: string,
  secret: string,
  schema: Schema,
): z.output<Schema> | null {
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [encoded, signature] = parts
  if (!encoded || !signature) return null

  const expected = createHmac('sha256', secret).update(`${purpose}.${encoded}`).digest()
  let provided: Buffer
  try {
    provided = Buffer.from(signature, 'base64url')
  } catch {
    return null
  }
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return null
  }

  let raw: unknown
  try {
    raw = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'))
  } catch {
    return null
  }

  const parsed = schema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

export function signUploadToken(payload: UploadTokenPayload, secret: string): string {
  const parsed = uploadTokenSchema.parse(payload)
  return signPayload(uploadTokenPurpose, parsed, secret)
}

export function verifyUploadToken(
  token: string,
  secret: string,
  expected: UploadTokenScope,
  now = Date.now(),
): UploadTokenPayload {
  const payload = verifySignedPayload(uploadTokenPurpose, token, secret, uploadTokenSchema)
  if (!payload || now >= payload.exp) {
    throw badRequest({
      code: 'invalid_upload_token',
      message: 'The upload token is invalid or expired.',
    })
  }
  if (
    payload.actorId !== expected.actorId ||
    payload.workspaceId !== expected.workspaceId ||
    payload.cardId !== expected.cardId ||
    payload.noteId !== expected.noteId
  ) {
    throw forbidden({
      code: 'upload_token_mismatch',
      message: 'The upload token does not match this request.',
    })
  }
  return payload
}

export function signLocalUploadToken(payload: LocalUploadTokenPayload, secret: string): string {
  const parsed = localUploadTokenSchema.parse(payload)
  return signPayload(localUploadTokenPurpose, parsed, secret)
}

export function verifyLocalUploadToken(token: string, secret: string, now = Date.now()): LocalUploadTokenPayload {
  const payload = verifySignedPayload(localUploadTokenPurpose, token, secret, localUploadTokenSchema)
  if (!payload || now >= payload.exp) {
    throw forbidden({
      code: 'invalid_upload_token',
      message: 'The upload URL is invalid or expired.',
    })
  }
  return payload
}
