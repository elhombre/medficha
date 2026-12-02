import { eq } from 'drizzle-orm'
import type { Transaction } from '../db/database.js'
import { personClinical, personClinicalChange } from '../db/schema.js'
import type { Actor } from '../workspaces/workspace-operations.js'

export type RhFactor = (typeof personClinical.$inferSelect)['rhFactor']

export async function readPersonClinical(tx: Transaction, personId: string) {
  const [clinical] = await tx
    .select({ rhFactor: personClinical.rhFactor })
    .from(personClinical)
    .where(eq(personClinical.personId, personId))
  return { rhFactor: clinical?.rhFactor ?? null }
}

// The caller holds a write lock on the person while authorizing and changing shared fields.
export async function updatePersonClinical(tx: Transaction, actor: Actor, personId: string, rhFactor: RhFactor) {
  const { rhFactor: previousRhFactor } = await readPersonClinical(tx, personId)
  if (previousRhFactor === rhFactor) return
  await tx
    .insert(personClinical)
    .values({ personId, rhFactor })
    .onConflictDoUpdate({ target: personClinical.personId, set: { rhFactor } })
  await tx.insert(personClinicalChange).values({ personId, authorId: actor.id, previousRhFactor, rhFactor })
}
