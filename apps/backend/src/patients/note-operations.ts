import { and, desc, eq, gt, inArray, or } from 'drizzle-orm'
import type { z } from 'zod'
import type { Database } from '../db/database.js'
import { attachment, attachmentCleanup, note } from '../db/schema.js'
import { badRequest, HttpError, notFound } from '../http-error.js'
import type { Actor } from '../workspaces/workspace-operations.js'
import {
  type AttachmentStorage,
  cancelFileReservation,
  cleanDeletedFiles,
  defaultUploadTokenTtlMs,
  reserveFile,
  sanitizeAttachmentFileName,
  signUploadToken,
  validateAttachmentByteSize,
  validateAttachmentHeader,
  verifyUploadToken,
} from './attachment-storage.js'
import { requireCard, requireWorkspace } from './patient-access.js'
import { withCard } from './patient-write.js'
import type { attachmentCommitInput, attachmentUploadIntentInput, noteInput } from './patient-write-contract.js'

type NoteInput = z.infer<typeof noteInput>
type AttachmentUploadIntentInput = z.infer<typeof attachmentUploadIntentInput>
type AttachmentCommitInput = z.infer<typeof attachmentCommitInput>
const stagingCleanupGraceMs = 5 * 60_000

const attachmentFields = {
  id: attachment.id,
  fileName: attachment.fileName,
  mediaType: attachment.mediaType,
  byteSize: attachment.byteSize,
}

export async function readNotes(db: Pick<Database, 'select'>, actor: Actor, cardId: string) {
  const visible =
    actor.role === 'doctor'
      ? or(eq(note.visibility, 'clinical'), eq(note.authorId, actor.id))
      : eq(note.visibility, 'clinical')
  const notes = await db
    .select()
    .from(note)
    .where(and(eq(note.cardId, cardId), visible))
    .orderBy(desc(note.createdAt), desc(note.id))
  if (!notes.length) return []
  const files = await db
    .select({ noteId: attachment.noteId, ...attachmentFields })
    .from(attachment)
    .where(
      inArray(
        attachment.noteId,
        notes.map(item => item.id),
      ),
    )
    .orderBy(attachment.createdAt, attachment.id)
  const byNote = new Map<string, Omit<(typeof files)[number], 'noteId'>[]>()
  for (const { noteId, ...file } of files) {
    const group = byNote.get(noteId)
    if (group) group.push(file)
    else byNote.set(noteId, [file])
  }
  return notes.map(({ id, visibility, text, createdAt, updatedAt }) => ({
    id,
    visibility,
    text,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
    attachments: byNote.get(id) ?? [],
  }))
}

function ownedNote(noteId: string, cardId: string, actor: Actor) {
  return and(eq(note.id, noteId), eq(note.cardId, cardId), eq(note.authorId, actor.id))
}

async function requireOwnedNote(db: Pick<Database, 'select'>, noteId: string, cardId: string, actor: Actor) {
  const [item] = await db
    .select({ id: note.id })
    .from(note)
    .where(ownedNote(noteId, cardId, actor))
  if (!item) throw notFound('This editable note is unavailable.')
}

function attachmentOnNote(id: string, noteId: string) {
  return and(eq(attachment.id, id), eq(attachment.noteId, noteId))
}

async function requireAttachment(db: Pick<Database, 'select'>, id: string, noteId: string) {
  const [file] = await db.select({ id: attachment.id }).from(attachment).where(attachmentOnNote(id, noteId))
  if (!file) throw notFound('This attachment is unavailable.')
}

export function createNote(db: Database, actor: Actor, workspaceId: string, cardId: string, input: NoteInput) {
  return withCard(db, actor, workspaceId, cardId, async tx => {
    const [created] = await tx
      .insert(note)
      .values({ ...input, cardId, authorId: actor.id })
      .returning({ id: note.id })
    return created
  })
}

export function editNote(
  db: Database,
  actor: Actor,
  workspaceId: string,
  cardId: string,
  noteId: string,
  input: NoteInput,
) {
  return withCard(db, actor, workspaceId, cardId, async tx => {
    const [updated] = await tx
      .update(note)
      .set({ ...input, updatedAt: new Date() })
      .where(ownedNote(noteId, cardId, actor))
      .returning({ id: note.id })
    if (!updated) throw notFound('This editable note is unavailable.')
  })
}

export async function deleteNote(
  db: Database,
  storage: AttachmentStorage,
  actor: Actor,
  workspaceId: string,
  cardId: string,
  noteId: string,
) {
  await withCard(db, actor, workspaceId, cardId, async tx => {
    const [deleted] = await tx
      .delete(note)
      .where(ownedNote(noteId, cardId, actor))
      .returning({ id: note.id })
    if (!deleted) throw notFound('This editable note is unavailable.')
  })
  await cleanDeletedFiles(db, storage)
}

export async function createAttachmentUploadIntent(
  db: Database,
  storage: AttachmentStorage,
  uploadSecret: string,
  actor: Actor,
  workspaceId: string,
  cardId: string,
  noteId: string,
  input: AttachmentUploadIntentInput,
) {
  validateAttachmentByteSize(input.byteSize)
  const fileName = sanitizeAttachmentFileName(input.fileName)

  const { storageKey, stagingKey, exp } = await withCard(db, actor, workspaceId, cardId, async tx => {
    await requireOwnedNote(tx, noteId, cardId, actor)
    if (input.replaceFileId) await requireAttachment(tx, input.replaceFileId, noteId)
    const exp = Date.now() + defaultUploadTokenTtlMs
    const storageKey = await reserveFile(tx, new Date(exp))
    const stagingKey = storage.copyUploadedObject
      ? await reserveFile(tx, new Date(exp + stagingCleanupGraceMs))
      : undefined
    return { storageKey, stagingKey, exp }
  })

  try {
    const target = await storage.createUploadTarget({
      storageKey: stagingKey ?? storageKey,
      byteSize: input.byteSize,
      expiresAt: exp,
    })
    const uploadToken = signUploadToken(
      {
        storageKey,
        stagingKey,
        actorId: actor.id,
        workspaceId,
        cardId,
        noteId,
        replaceFileId: input.replaceFileId ?? null,
        fileName,
        byteSize: input.byteSize,
        exp,
      },
      uploadSecret,
    )
    return {
      uploadToken,
      uploadUrl: target.url,
      method: target.method,
      headers: target.headers,
    }
  } catch (error) {
    await cancelFileReservation(db, storageKey, storage)
    throw error
  }
}

function missingUpload(): never {
  throw badRequest({ code: 'upload_missing', message: 'The uploaded file was not found.' })
}

function unavailableReservation(): never {
  throw badRequest({
    code: 'invalid_upload_token',
    message: 'The upload reservation has expired or was already used.',
  })
}

export async function commitAttachmentUpload(
  db: Database,
  storage: AttachmentStorage,
  uploadSecret: string,
  actor: Actor,
  workspaceId: string,
  cardId: string,
  noteId: string,
  input: AttachmentCommitInput,
) {
  const token = verifyUploadToken(input.uploadToken, uploadSecret, {
    actorId: actor.id,
    workspaceId,
    cardId,
    noteId,
  })

  if (Boolean(token.stagingKey) !== Boolean(storage.copyUploadedObject)) {
    throw badRequest({
      code: 'invalid_upload_token',
      message: 'The upload token is invalid or expired.',
    })
  }
  const copyCleanupAfter = token.stagingKey ? new Date(token.exp + stagingCleanupGraceMs) : undefined
  if (copyCleanupAfter) {
    // Retire the copy slot before I/O so a rolled-back commit cannot repeat a copy with a mutable source.
    const [claimed] = await db
      .update(attachmentCleanup)
      .set({ after: copyCleanupAfter })
      .where(
        and(
          eq(attachmentCleanup.storageKey, token.storageKey),
          eq(attachmentCleanup.after, new Date(token.exp)),
          gt(attachmentCleanup.after, new Date()),
        ),
      )
      .returning({ storageKey: attachmentCleanup.storageKey })
    if (!claimed) unavailableReservation()
  }

  const result = await withCard(db, actor, workspaceId, cardId, async tx => {
    await requireOwnedNote(tx, noteId, cardId, actor)
    if (token.replaceFileId) await requireAttachment(tx, token.replaceFileId, noteId)
    const [reservation] = await tx
      .select()
      .from(attachmentCleanup)
      .where(eq(attachmentCleanup.storageKey, token.storageKey))
      .for('update')
    const now = Date.now()
    if (
      !reservation ||
      token.exp <= now ||
      reservation.after.getTime() <= now ||
      (copyCleanupAfter && reservation.after.getTime() !== copyCleanupAfter.getTime())
    ) {
      unavailableReservation()
    }
    let values: typeof attachment.$inferInsert
    try {
      if (token.stagingKey && storage.copyUploadedObject) {
        if (!(await storage.copyUploadedObject(token.stagingKey, token.storageKey))) missingUpload()
      }
      const inspected = await storage.inspectObject(token.storageKey)
      if (!inspected) missingUpload()
      validateAttachmentByteSize(inspected.byteSize)
      if (inspected.byteSize !== token.byteSize) {
        throw badRequest('Uploaded file size does not match the reserved upload.')
      }
      values = {
        noteId,
        fileName: token.fileName,
        mediaType: validateAttachmentHeader(inspected.headerBytes),
        byteSize: inspected.byteSize,
        storageKey: token.storageKey,
      }
    } catch (error) {
      // Allow an uncertain S3 copy to finish before cleanup, with this reservation retired.
      if (!copyCleanupAfter || (error instanceof HttpError && error.status !== 503)) {
        await tx
          .update(attachmentCleanup)
          .set({ after: new Date() })
          .where(eq(attachmentCleanup.storageKey, token.storageKey))
      }
      return { error }
    }
    await tx.delete(attachmentCleanup).where(eq(attachmentCleanup.storageKey, token.storageKey))
    const [record] = token.replaceFileId
      ? await tx
          .update(attachment)
          .set(values)
          .where(attachmentOnNote(token.replaceFileId, noteId))
          .returning(attachmentFields)
      : await tx.insert(attachment).values(values).returning(attachmentFields)
    return { record }
  })
  if ('error' in result || token.replaceFileId) await cleanDeletedFiles(db, storage)
  if ('error' in result) throw result.error
  return { attachment: result.record, replaced: Boolean(token.replaceFileId) }
}

export async function deleteAttachment(
  db: Database,
  storage: AttachmentStorage,
  actor: Actor,
  workspaceId: string,
  cardId: string,
  noteId: string,
  id: string,
) {
  await withCard(db, actor, workspaceId, cardId, async tx => {
    await requireOwnedNote(tx, noteId, cardId, actor)
    const [deleted] = await tx.delete(attachment).where(attachmentOnNote(id, noteId)).returning({ id: attachment.id })
    if (!deleted) throw notFound('This attachment is unavailable.')
  })
  await cleanDeletedFiles(db, storage)
}

export function readAttachment(
  db: Database,
  actor: Actor,
  workspaceId: string,
  cardId: string,
  noteId: string,
  id: string,
) {
  return db.transaction(async tx => {
    await requireWorkspace(tx, actor, workspaceId)
    await requireCard(tx, workspaceId, cardId)
    const visible =
      actor.role === 'doctor'
        ? or(eq(note.visibility, 'clinical'), eq(note.authorId, actor.id))
        : eq(note.visibility, 'clinical')
    const [record] = await tx
      .select(attachmentFields)
      .from(attachment)
      .innerJoin(note, eq(attachment.noteId, note.id))
      .where(and(attachmentOnNote(id, noteId), eq(note.cardId, cardId), visible))
      .for('share', { of: [attachment, note] })
    if (!record) throw notFound('This attachment is unavailable.')
    return record
  })
}

export function readAttachmentContent(
  db: Database,
  storage: AttachmentStorage,
  actor: Actor,
  workspaceId: string,
  cardId: string,
  noteId: string,
  id: string,
) {
  return db.transaction(async tx => {
    await requireWorkspace(tx, actor, workspaceId)
    await requireCard(tx, workspaceId, cardId)
    const visible =
      actor.role === 'doctor'
        ? or(eq(note.visibility, 'clinical'), eq(note.authorId, actor.id))
        : eq(note.visibility, 'clinical')
    const [record] = await tx
      .select({ ...attachmentFields, storageKey: attachment.storageKey })
      .from(attachment)
      .innerJoin(note, eq(attachment.noteId, note.id))
      .where(and(attachmentOnNote(id, noteId), eq(note.cardId, cardId), visible))
      .for('share', { of: [attachment, note] })
    if (!record) throw notFound('This attachment is unavailable.')
    return storage.createDownloadResponse({
      storageKey: record.storageKey,
      fileName: record.fileName,
      mediaType: record.mediaType,
    })
  })
}
