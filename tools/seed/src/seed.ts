import { createHash, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { rhFactors } from 'backend/clinical-data'
import { diagnoses } from 'backend/clinical-finding-contract'
import { replaceClinicalFindings } from 'backend/clinical-findings'
import type { Database, Transaction } from 'backend/db'
import { deliveryOutcome, obgynFetusFindingCodes, referenceGestation } from 'backend/obgyn/clinical-data'
import { isSchoolLessonEventType, obgynEventUniqueKey } from 'backend/obgyn/event-policy'
import { obgynFindingKind } from 'backend/obgyn/finding-kinds'
import { savePregnancy } from 'backend/obgyn/pregnancy-write'
import {
  cardEditInput,
  eventInput,
  observationInput,
  personEditInput,
  personInput,
} from 'backend/patients/write-contract'
import { referenceScope } from 'backend/reference-scope'
import { diagnosisDefinitionSchema, type ReferenceDefinition } from 'backend/references-data'
import {
  caseEvent,
  patientCard,
  patientCase,
  person,
  personClinical,
  referenceEntry,
  workspace,
  workspaceSeedImport,
} from 'backend/schema'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { OperatorError } from './operator-error.js'

const seedEvent = z
  .strictObject(eventInput.shape)
  .partial()
  .required({ eventType: true })
  .refine(value => Boolean(value.scheduledDate) || (!value.scheduledTime && value.status !== 'scheduled'), {
    path: ['scheduledDate'],
    message: 'A scheduled event or an appointment time requires an appointment date.',
  })
  .refine(
    value => !value.targetEndDate || Boolean(value.targetStartDate && value.targetStartDate <= value.targetEndDate),
    {
      path: ['targetEndDate'],
      message: 'A target end date requires a start date and cannot precede it.',
    },
  )
  .refine(
    value => !value.actualEndDate || Boolean(value.actualStartDate && value.actualStartDate <= value.actualEndDate),
    {
      path: ['actualEndDate'],
      message: 'An actual end date requires a start date and cannot precede it.',
    },
  )
  .refine(value => !isSchoolLessonEventType(value.eventType) || value.status === 'completed', {
    path: ['status'],
    message: 'An imported school lesson must be completed. Its date may be omitted.',
  })

const seedDiagnoses = diagnoses.superRefine((items, context) => {
  const seen = new Set<string>()
  for (const [index, item] of items.entries()) {
    if (item.code === 'other') {
      if (!item.text || item.value !== undefined || item.denominator !== undefined) {
        context.addIssue({
          code: 'custom',
          path: [index],
          message: 'A free-text diagnosis requires non-empty text and no other parameter.',
        })
      }
      continue
    }
    const key = JSON.stringify([item.code, item.fetusNumber ?? null])
    if (seen.has(key)) {
      context.addIssue({
        code: 'custom',
        path: [index, 'code'],
        message: 'Each reference diagnosis can appear only once for the same fetus or observation.',
      })
    }
    seen.add(key)
  }
})

const [generalObservation, pregnancyObservation] = observationInput.options
const seedCaseFields = { diagnoses: seedDiagnoses.default([]), events: z.array(seedEvent).default([]) }

const seedCase = z
  .discriminatedUnion('caseType', [
    generalObservation.extend(seedCaseFields),
    pregnancyObservation
      .partial({ previousCsCount: true, regDate: true, regWeeks: true, regDays: true, chorionCount: true })
      .extend({
        ...seedCaseFields,
        deliveryOutcome: deliveryOutcome.optional(),
        referenceGestation: referenceGestation.optional(),
      }),
  ])
  .superRefine((item, context) => {
    const invalidFetus = item.diagnoses.some(
      diagnosis =>
        diagnosis.fetusNumber !== undefined &&
        (item.caseType !== 'pregnancy' ||
          diagnosis.fetusNumber > item.fetusCount ||
          !obgynFetusFindingCodes.some(code => code === diagnosis.code)),
    )
    if (invalidFetus)
      context.addIssue({
        code: 'custom',
        path: ['diagnoses'],
        message: 'The selected fetus is unavailable for this diagnosis.',
      })
    const lessons = item.events.filter(event => isSchoolLessonEventType(event.eventType)).map(event => event.eventType)
    if (item.caseType === 'general') {
      if (item.diagnoses.some(diagnosis => obgynFetusFindingCodes.some(code => code === diagnosis.code))) {
        context.addIssue({
          code: 'custom',
          path: ['diagnoses'],
          message: 'This clinical finding belongs to a pregnancy.',
        })
      }
      if (lessons.length) {
        context.addIssue({ code: 'custom', path: ['events'], message: 'School lessons belong to a pregnancy.' })
      }
      return
    }

    if (new Set(lessons).size !== lessons.length) {
      context.addIssue({ code: 'custom', path: ['events'], message: 'Each school lesson can appear only once.' })
    }
    if (item.regDays != null && item.regWeeks == null) {
      context.addIssue({
        code: 'custom',
        path: ['regDays'],
        message: 'Registration days require a number of completed weeks.',
      })
    }
    if (item.chorionCount != null && item.chorionCount > item.fetusCount) {
      context.addIssue({
        code: 'custom',
        path: ['chorionCount'],
        message: 'The chorion count cannot exceed the fetus count.',
      })
    }
    if (item.outcomeDate && (item.status === 'active' || item.status === 'delivered')) {
      context.addIssue({
        code: 'custom',
        path: ['outcomeDate'],
        message: 'Use deliveryOutcome.date for a delivery and outcomeDate for a transfer, discharge, or termination.',
      })
    }
  })

const seedPatient = z.strictObject({
  person: personInput.extend({
    surnameHistory: personEditInput.shape.surnameHistory.optional(),
    contactPhone: personEditInput.shape.contactPhone,
  }),
  card: cardEditInput.extend({ rhFactor: z.enum(rhFactors).nullable() }).partial(),
  cases: z.array(seedCase),
})

const seedFile = z.strictObject({
  version: z.literal(1),
  patients: z.array(seedPatient).min(1),
})

export async function readSeed(path: string) {
  let contents: Buffer
  try {
    contents = await readFile(path)
  } catch {
    throw new OperatorError('Could not read the seed file.')
  }

  let json: unknown
  try {
    json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(contents))
  } catch {
    throw new OperatorError('The seed file must contain valid UTF-8 JSON.')
  }
  const parsed = seedFile.safeParse(json)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const field = issue.path.join('.') || 'the root'
    const detail = issue.code === 'custom' ? issue.message : issue.code
    throw new OperatorError(`Invalid seed structure at ${field} (${detail}).`)
  }

  return { digest: createHash('sha256').update(contents).digest('hex'), patients: parsed.data.patients }
}

function validateSeedDiagnoses(items: z.infer<typeof diagnoses>, byCode: ReadonlyMap<string, ReferenceDefinition>) {
  for (const item of items) {
    if (item.code === 'other') continue
    if (!byCode.has(item.code)) throw new OperatorError('A seed diagnosis code is missing from the reference catalog.')

    const { param, options } = diagnosisDefinitionSchema.parse(byCode.get(item.code) ?? { param: 'none' })
    if (item.value !== undefined && (param !== 'enum' || !options?.some(option => option.value === item.value))) {
      throw new OperatorError('A seed diagnosis contains an unsupported list option.')
    }
    if (item.denominator !== undefined && param !== 'ratio') {
      throw new OperatorError('A seed diagnosis does not accept a ratio denominator.')
    }
    if (item.text !== undefined && param !== 'text' && (param !== 'enum' || item.value !== undefined)) {
      throw new OperatorError('A seed diagnosis does not accept a text parameter.')
    }
  }
}

export async function loadSeed(
  db: Database | Transaction,
  workspaceId: string,
  { digest, patients }: Awaited<ReturnType<typeof readSeed>>,
) {
  return db.transaction(async tx => {
    const [target] = await tx
      .select({
        ownerId: workspace.ownerId,
        specialty: workspace.specialty,
        defaultCaseType: workspace.defaultCaseType,
      })
      .from(workspace)
      .where(eq(workspace.id, workspaceId))
      .for('key share')
    if (!target) throw new OperatorError('The target workspace does not exist.')

    const cardCount = patients.length
    const caseCount = patients.reduce((total, patient) => total + patient.cases.length, 0)
    const [marker] = await tx
      .insert(workspaceSeedImport)
      .values({ workspaceId, digest, cardCount, caseCount })
      .onConflictDoNothing()
      .returning({ digest: workspaceSeedImport.digest })
    if (!marker) return { cardCount, caseCount, alreadyLoaded: true }
    if (patients.some(patient => patient.cases.some(item => item.caseType !== target.defaultCaseType))) {
      throw new OperatorError('The source contains observations outside the target journal type.')
    }

    const diagnosisRefs = await tx
      .select({ code: referenceEntry.code, definition: referenceEntry.definition, kind: referenceEntry.findingKind })
      .from(referenceEntry)
      .where(and(eq(referenceEntry.catalog, 'diagnosis'), referenceScope(target.specialty)))
      .for('share')
    const diagnosisByCode = new Map(diagnosisRefs.map(entry => [entry.code, entry.definition]))
    const findingKindByCode = new Map(diagnosisRefs.map(entry => [entry.code, entry.kind]))

    for (const patient of patients) {
      const personId = randomUUID()
      const cardId = randomUUID()
      await tx.insert(person).values({ ...patient.person, id: personId, createdByUserId: target.ownerId })
      const { rhFactor, ...card } = patient.card
      await tx.insert(patientCard).values({ ...card, id: cardId, personId, workspaceId })
      if (rhFactor) await tx.insert(personClinical).values({ personId, rhFactor })

      for (const item of patient.cases) {
        const caseId = randomUUID()
        const { caseType, reason, tags, diagnoses, events } = item
        validateSeedDiagnoses(diagnoses, diagnosisByCode)
        await tx.insert(patientCase).values({
          id: caseId,
          patientCardId: cardId,
          caseType,
          reason,
          tags,
          generalStatus: item.caseType === 'general' ? item.status : null,
        })
        await replaceClinicalFindings(
          tx,
          caseId,
          diagnoses.map(diagnosis => ({
            ...diagnosis,
            kind: findingKindByCode.get(diagnosis.code) ?? obgynFindingKind(diagnosis.code),
          })),
        )
        if (item.caseType === 'pregnancy') {
          const { caseType, reason, tags, diagnoses, events, ...pregnancy } = item
          await savePregnancy(tx, caseId, pregnancy)
        }
        for (const event of events) {
          await tx.insert(caseEvent).values({ ...event, caseId, uniqueKey: obgynEventUniqueKey(caseType, event, true) })
        }
      }
    }

    return { cardCount, caseCount, alreadyLoaded: false }
  })
}
