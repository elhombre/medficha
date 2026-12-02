import { splitReferenceDefinition } from '../references/reference-scope.js'
import { obgynReferenceEntries } from '../specialties/obgyn/references/definitions.js'
import { obgynFindingKind } from '../specialties/obgyn/references/finding-kinds.js'
import type { Database, Transaction } from './database.js'
import { referenceEntry, referenceEntrySpecialty } from './schema.js'

export async function seedDefaultReferences(db: Database | Transaction) {
  await db.transaction(async tx => {
    const entries = obgynReferenceEntries.map(entry => {
      const { base, options } = splitReferenceDefinition(entry.definition)
      return { entry, base, options }
    })
    const inserted = await tx
      .insert(referenceEntry)
      .values(
        entries.map(({ entry, base }) => ({
          ...entry,
          definition: base,
          findingKind: entry.catalog === 'diagnosis' ? obgynFindingKind(entry.code) : null,
        })),
      )
      .onConflictDoNothing({ target: [referenceEntry.catalog, referenceEntry.code] })
      .returning({ id: referenceEntry.id, catalog: referenceEntry.catalog, code: referenceEntry.code })
    if (!inserted.length) return
    await tx.insert(referenceEntrySpecialty).values(
      inserted.map(row => {
        const definition = entries.find(({ entry }) => entry.catalog === row.catalog && entry.code === row.code)
        return { referenceId: row.id, specialty: 'obgyn' as const, options: definition?.options }
      }),
    )
  })
}
