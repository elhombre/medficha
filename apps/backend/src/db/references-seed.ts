import { obgynReferenceEntries } from '../specialties/obgyn/references/definitions.js'
import type { Database, Transaction } from './database.js'
import { referenceEntry } from './schema.js'

export async function seedDefaultReferences(db: Database | Transaction) {
  await db
    .insert(referenceEntry)
    .values(obgynReferenceEntries)
    .onConflictDoNothing({ target: [referenceEntry.catalog, referenceEntry.code] })
}
