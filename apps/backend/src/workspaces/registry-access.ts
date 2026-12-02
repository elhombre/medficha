import { and, eq } from 'drizzle-orm'
import type { Transaction } from '../db/database.js'
import { user } from '../db/schema.js'
import { forbidden } from '../http-error.js'
import type { Actor } from './workspace-operations.js'

export async function registryAdmin(tx: Transaction, actor: Actor, lock = false) {
  const query = tx
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.id, actor.id), eq(user.isRegistryAdmin, true)))
  const [editor] = await (lock ? query.for('share') : query)
  return Boolean(editor)
}

export async function requireRegistryAdmin(tx: Transaction, actor: Actor) {
  if (!(await registryAdmin(tx, actor, true))) throw forbidden('The registry administrator permission is required.')
}
