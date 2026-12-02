import { and, isNull, or, sql } from 'drizzle-orm'
import type { DiagnosisDefinition, ReferenceDefinition } from '../db/references-data.js'
import { referenceEntry, referenceEntrySpecialty } from '../db/schema.js'

export type Specialty = (typeof referenceEntrySpecialty.$inferSelect)['specialty']

export function referenceScope(specialty: Specialty) {
  return or(
    and(sql`${referenceEntry.catalog} <> 'diagnosis'`, isNull(referenceEntry.specialty)),
    sql`exists (select 1 from ${referenceEntrySpecialty}
      where ${referenceEntrySpecialty.referenceId} = ${referenceEntry.id}
        and ${referenceEntrySpecialty.specialty} = ${specialty})`,
  )
}

export function splitReferenceDefinition(definition: ReferenceDefinition) {
  if (definition && 'param' in definition) {
    const { suggestHighRisk, ...base } = definition
    return { base, options: suggestHighRisk ? { suggestHighRisk } : null }
  }
  return { base: definition, options: null }
}

export function withReferenceOptions(
  definition: ReferenceDefinition,
  options: (typeof referenceEntrySpecialty.$inferSelect)['options'],
): ReferenceDefinition {
  if (!options || !definition || !('param' in definition)) return definition
  return { ...definition, ...options } satisfies DiagnosisDefinition
}
