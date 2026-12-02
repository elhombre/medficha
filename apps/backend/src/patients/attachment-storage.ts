import { randomUUID } from 'node:crypto'
import { eq, lte } from 'drizzle-orm'
import type { Database, Transaction } from '../db/database.js'
import { attachmentCleanup } from '../db/schema.js'
import type { AttachmentStorage } from './storage/types.js'

export * from './storage/index.js'

export async function reserveFile(tx: Transaction, after: Date) {
  const storageKey = randomUUID()
  await tx.insert(attachmentCleanup).values({ storageKey, after })
  return storageKey
}

export async function collectDeletedFiles(db: Database, storage: AttachmentStorage) {
  return db.transaction(async tx => {
    let deferred = 0
    const rows = await tx
      .select()
      .from(attachmentCleanup)
      .where(lte(attachmentCleanup.after, new Date()))
      .for('update', { skipLocked: true })
    for (const { storageKey } of rows) {
      try {
        await storage.deleteObject(storageKey)
      } catch {
        deferred++
        continue
      }
      await tx.delete(attachmentCleanup).where(eq(attachmentCleanup.storageKey, storageKey))
    }
    return deferred
  })
}

export async function cleanDeletedFiles(db: Database, storage: AttachmentStorage) {
  try {
    if (await collectDeletedFiles(db, storage)) console.error('Some attachment files are pending deletion.')
  } catch {
    console.error('Attachment file cleanup could not finish.')
  }
}

export async function cancelFileReservation(db: Database, storageKey: string, storage: AttachmentStorage) {
  try {
    await db.update(attachmentCleanup).set({ after: new Date() }).where(eq(attachmentCleanup.storageKey, storageKey))
    await cleanDeletedFiles(db, storage)
  } catch {
    console.error('The attachment reservation will be retried after expiry.')
  }
}
