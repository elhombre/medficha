import { asc, eq, inArray, sql } from 'drizzle-orm'
import { replaceClinicalFindings } from '../patients/clinical-findings.js'
import { splitReferenceDefinition } from '../references/reference-scope.js'
import { schoolLessonEventTypes } from '../specialties/obgyn/event-policy.js'
import { obgynFindingKind } from '../specialties/obgyn/references/finding-kinds.js'
import { obgynCard, obgynDiagnoses } from '../specialties/obgyn/schema.js'
import type { Database } from './database.js'
import {
  caseEvent,
  caseFinding,
  clinicalDataTransfer,
  patientCard,
  person,
  personClinical,
  referenceEntry,
  referenceEntrySpecialty,
} from './schema.js'

const transferName = 'phase-11-clinical-data'

type RhWarning = {
  patient: string
  personId: string
  cardId: string
  chosen: 'positive' | 'negative'
  different: 'positive' | 'negative'
}

export async function portClinicalData(db: Database, dryRun = false) {
  const report = { alreadyTransferred: false, clinicalProfiles: 0, findings: 0, events: 0, warnings: [] as RhWarning[] }
  const preview = new Error('Roll back the clinical data preview.')
  try {
    await db.transaction(async tx => {
      const [checkpoint] = await tx
        .insert(clinicalDataTransfer)
        .values({ name: transferName })
        .onConflictDoNothing()
        .returning({ name: clinicalDataTransfer.name })
      if (!checkpoint) {
        report.alreadyTransferred = true
        return
      }

      const legacyRh = await tx
        .select({
          personId: person.id,
          cardId: patientCard.id,
          lastName: person.lastName,
          firstName: person.firstName,
          patronymic: person.patronymic,
          rhFactor: obgynCard.rhFactor,
        })
        .from(obgynCard)
        .innerJoin(patientCard, eq(obgynCard.cardId, patientCard.id))
        .innerJoin(person, eq(patientCard.personId, person.id))
        .orderBy(asc(person.id), asc(patientCard.id))
      const chosenByPerson = new Map<string, (typeof legacyRh)[number]['rhFactor']>()
      for (const row of legacyRh) {
        const chosen = chosenByPerson.get(row.personId)
        if (chosen === undefined) {
          chosenByPerson.set(row.personId, row.rhFactor)
        } else if (chosen !== row.rhFactor) {
          report.warnings.push({
            patient: [row.lastName, row.firstName, row.patronymic].filter(Boolean).join(' ') || 'Unnamed patient',
            personId: row.personId,
            cardId: row.cardId,
            chosen,
            different: row.rhFactor,
          })
        }
      }
      for (const [personId, rhFactor] of chosenByPerson) {
        const inserted = await tx
          .insert(personClinical)
          .values({ personId, rhFactor })
          .onConflictDoNothing()
          .returning({ personId: personClinical.personId })
        report.clinicalProfiles += inserted.length
      }

      const references = await tx.select().from(referenceEntry)
      for (const entry of references) {
        if (entry.catalog !== 'diagnosis' && entry.specialty === null) continue
        const { base, options } = splitReferenceDefinition(entry.definition)
        await tx
          .insert(referenceEntrySpecialty)
          .values({ referenceId: entry.id, specialty: entry.specialty ?? 'obgyn', options })
          .onConflictDoNothing()
        await tx
          .update(referenceEntry)
          .set({
            definition: base,
            findingKind: entry.catalog === 'diagnosis' ? (entry.findingKind ?? obgynFindingKind(entry.code)) : null,
          })
          .where(eq(referenceEntry.id, entry.id))
      }

      const legacyFindings = await tx
        .select()
        .from(obgynDiagnoses)
        .where(sql`not exists (select 1 from ${caseFinding} where ${caseFinding.caseId} = ${obgynDiagnoses.caseId})`)
      for (const { caseId, diagnoses } of legacyFindings) {
        await replaceClinicalFindings(
          tx,
          caseId,
          diagnoses.map(item => ({ ...item, kind: obgynFindingKind(item.code) })),
        )
        report.findings += diagnoses.length
      }

      const events = await tx
        .update(caseEvent)
        .set({ uniqueKey: sql`${caseEvent.eventType}` })
        .where(inArray(caseEvent.eventType, schoolLessonEventTypes))
        .returning({ id: caseEvent.id })
      report.events = events.length
      if (dryRun) throw preview
    })
  } catch (error) {
    if (error !== preview) throw error
  }
  return report
}
