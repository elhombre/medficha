import { and, eq, inArray } from 'drizzle-orm'
import type { z } from 'zod'
import type { Database, Transaction } from '../db/database.js'
import { type DiagnosisDefinition, isSchoolLessonEventType } from '../db/references-data.js'
import { caseEvent, patientCard, patientCase, referenceEntry } from '../db/schema.js'
import { badRequest, notFound } from '../http-error.js'
import type { diagnosisItem } from '../specialties/obgyn/clinical-data.js'
import { savePregnancy } from '../specialties/obgyn/pregnancy-write.js'
import { obgynCard, obgynDiagnoses } from '../specialties/obgyn/schema.js'
import type { Actor } from '../workspaces/workspace-operations.js'
import { requireCard, requireObservation, requireWritableWorkspace } from './patient-access.js'
import type {
  cardEditInput,
  diagnosesInput,
  eventInput,
  observationInput,
  pregnancyDeliveryInput,
} from './patient-write-contract.js'

type CardEditInput = z.infer<typeof cardEditInput>
type ObservationInput = z.infer<typeof observationInput>
type ObservationRow = typeof patientCase.$inferSelect
type EventInput = z.infer<typeof eventInput>
type DeliveryInput = z.infer<typeof pregnancyDeliveryInput>
type DiagnosisItem = z.infer<typeof diagnosisItem>

export function withCard<T>(
  db: Database,
  actor: Actor,
  workspaceId: string,
  cardId: string,
  action: (tx: Transaction) => Promise<T>,
) {
  return db.transaction(async tx => {
    await requireWritableWorkspace(tx, actor, workspaceId)
    await requireCard(tx, workspaceId, cardId)
    return action(tx)
  })
}

export function withObservation<T>(
  db: Database,
  actor: Actor,
  workspaceId: string,
  cardId: string,
  caseId: string,
  action: (tx: Transaction, row: ObservationRow) => Promise<T>,
) {
  return withCard(db, actor, workspaceId, cardId, async tx => {
    const item = await requireObservation(tx, cardId, caseId)
    return action(tx, item)
  })
}

export async function updateCardFields(tx: Transaction, cardId: string, input: Partial<CardEditInput>) {
  const { rhFactor, ...values } = input
  if (Object.keys(values).length) await tx.update(patientCard).set(values).where(eq(patientCard.id, cardId))
  if (rhFactor) {
    await tx
      .insert(obgynCard)
      .values({ cardId, rhFactor })
      .onConflictDoUpdate({ target: obgynCard.cardId, set: { rhFactor } })
  } else if (rhFactor === null) {
    await tx.delete(obgynCard).where(eq(obgynCard.cardId, cardId))
  }
}

export function deletePatient(db: Database, actor: Actor, workspaceId: string, cardId: string) {
  return db.transaction(async tx => {
    await requireWritableWorkspace(tx, actor, workspaceId)
    const card = await requireCard(tx, workspaceId, cardId, true)
    if (!card.deletedAt) await tx.update(patientCard).set({ deletedAt: new Date() }).where(eq(patientCard.id, cardId))
  })
}

export function restorePatient(db: Database, actor: Actor, workspaceId: string, cardId: string) {
  return db.transaction(async tx => {
    await requireWritableWorkspace(tx, actor, workspaceId)
    const card = await requireCard(tx, workspaceId, cardId, true)
    if (card.deletedAt) await tx.update(patientCard).set({ deletedAt: null }).where(eq(patientCard.id, cardId))
  })
}

function requirePregnancy(observation: ObservationRow) {
  if (observation.caseType !== 'pregnancy') throw notFound('This pregnancy is unavailable.')
}

function validateObservation(input: ObservationInput) {
  if (input.caseType === 'pregnancy' && input.chorionCount !== null && input.chorionCount > input.fetusCount) {
    throw badRequest({
      statusCode: 400,
      code: 'chorion_count',
      message: 'Chorion count cannot exceed fetus count.',
    })
  }
}

export function createObservation(
  db: Database,
  actor: Actor,
  workspaceId: string,
  cardId: string,
  input: ObservationInput,
) {
  return withCard(db, actor, workspaceId, cardId, async tx => {
    validateObservation(input)
    const { caseType, reason, tags } = input
    const [created] = await tx
      .insert(patientCase)
      .values({
        patientCardId: cardId,
        caseType,
        reason,
        tags,
        generalStatus: input.caseType === 'general' ? input.status : null,
      })
      .returning({ id: patientCase.id })
    if (input.caseType === 'pregnancy') {
      const { caseType: type, tags: observationTags, reason: visitReason, ...pregnancy } = input
      await savePregnancy(tx, created.id, pregnancy)
    }
    return created
  })
}

export function editObservation(
  db: Database,
  actor: Actor,
  workspaceId: string,
  cardId: string,
  caseId: string,
  input: ObservationInput,
) {
  return withObservation(db, actor, workspaceId, cardId, caseId, async (tx, observation) => {
    if (input.caseType !== observation.caseType) throw badRequest('The observation type cannot be changed.')
    validateObservation(input)
    const { tags, reason } = input
    await tx
      .update(patientCase)
      .set({
        tags: tags ?? observation.tags,
        reason: reason === undefined ? observation.reason : reason,
        generalStatus: input.caseType === 'general' ? input.status : null,
      })
      .where(eq(patientCase.id, caseId))
    if (input.caseType === 'general') return

    const { caseType, tags: ignoredTags, reason: ignoredReason, ...values } = input
    await savePregnancy(tx, caseId, values)
  })
}

export function deleteObservation(db: Database, actor: Actor, workspaceId: string, cardId: string, caseId: string) {
  return withObservation(db, actor, workspaceId, cardId, caseId, async tx => {
    await tx.delete(patientCase).where(eq(patientCase.id, caseId))
  })
}

function validateDiagnosisEntry(
  item: DiagnosisItem,
  entry: typeof referenceEntry.$inferSelect,
  previouslyRecorded: boolean,
): DiagnosisItem {
  if (entry.archived && !previouslyRecorded) {
    throw badRequest({
      statusCode: 400,
      code: 'archived_diagnosis_code',
      message: 'Archived diagnoses cannot be added to new records.',
    })
  }
  const definition = (entry.definition ?? { param: 'none' }) as DiagnosisDefinition
  switch (definition.param) {
    case 'none':
      if (item.value !== undefined || item.denominator !== undefined || item.text !== undefined) {
        throw badRequest('This diagnosis does not take a parameter.')
      }
      return { code: item.code }
    case 'enum': {
      if (item.denominator !== undefined || item.text !== undefined) {
        throw badRequest('This diagnosis accepts only an option value.')
      }
      if (item.value !== undefined) {
        const validOption = definition.options?.some(option => option.value === item.value)
        if (!validOption) {
          throw badRequest('Choose a valid diagnosis parameter value.')
        }
        return { code: item.code, value: item.value }
      }
      return { code: item.code }
    }
    case 'ratio':
      if (item.value !== undefined || item.text !== undefined) {
        throw badRequest('This diagnosis accepts only a numeric ratio denominator.')
      }
      return item.denominator !== undefined ? { code: item.code, denominator: item.denominator } : { code: item.code }
    case 'text':
      if (item.value !== undefined || item.denominator !== undefined) {
        throw badRequest('This diagnosis accepts only a text parameter.')
      }
      return item.text !== undefined ? { code: item.code, text: item.text } : { code: item.code }
  }
}

export function editDiagnoses(
  db: Database,
  actor: Actor,
  workspaceId: string,
  cardId: string,
  caseId: string,
  { diagnoses }: z.infer<typeof diagnosesInput>,
) {
  return withObservation(db, actor, workspaceId, cardId, caseId, async tx => {
    const dictionaryCodes = diagnoses.filter(item => item.code !== 'other').map(item => item.code)
    if (new Set(dictionaryCodes).size !== dictionaryCodes.length) {
      throw badRequest({
        statusCode: 400,
        code: 'duplicate_diagnosis',
        message: 'Each diagnosis can appear only once.',
      })
    }

    const [currentRow] = await tx
      .select({ diagnoses: obgynDiagnoses.diagnoses })
      .from(obgynDiagnoses)
      .where(eq(obgynDiagnoses.caseId, caseId))
      .for('update')
    const previousByCode = new Map(currentRow?.diagnoses.map(item => [item.code, item]))
    const catalogEntries = dictionaryCodes.length
      ? await tx
          .select()
          .from(referenceEntry)
          .where(and(eq(referenceEntry.catalog, 'diagnosis'), inArray(referenceEntry.code, dictionaryCodes)))
          .for('share')
      : []
    const byCode = new Map(catalogEntries.map(entry => [entry.code, entry]))

    const normalized: DiagnosisItem[] = diagnoses.map(item => {
      if (item.code === 'other') {
        if (!item.text || item.value !== undefined || item.denominator !== undefined) {
          throw badRequest('A free-text diagnosis requires non-empty text.')
        }
        return { code: 'other', text: item.text }
      }
      const previous = previousByCode.get(item.code)
      if (
        previous &&
        item.value === previous.value &&
        item.denominator === previous.denominator &&
        item.text === previous.text
      ) {
        return previous
      }
      const entry = byCode.get(item.code)
      if (!entry) {
        throw badRequest({
          statusCode: 400,
          code: 'invalid_diagnosis_code',
          message: 'Choose a diagnosis from the reference directory.',
        })
      }
      return validateDiagnosisEntry(item, entry, Boolean(previous))
    })

    await tx
      .insert(obgynDiagnoses)
      .values({ caseId, diagnoses: normalized })
      .onConflictDoUpdate({ target: obgynDiagnoses.caseId, set: { diagnoses: normalized } })
  })
}

export function editDelivery(
  db: Database,
  actor: Actor,
  workspaceId: string,
  cardId: string,
  caseId: string,
  input: DeliveryInput,
) {
  return withObservation(db, actor, workspaceId, cardId, caseId, async (tx, observation) => {
    requirePregnancy(observation)
    await savePregnancy(tx, caseId, { status: 'delivered', outcomeDate: null, deliveryOutcome: input })
  })
}

function throwDuplicateLesson(): never {
  throw badRequest({
    statusCode: 400,
    code: 'duplicate_school_lesson',
    message: 'This school lesson is already recorded.',
  })
}

function handleLessonConflict(error: unknown): never {
  const cause = (error as { cause?: { code?: string; constraint?: string } }).cause
  if (cause?.code === '23505' && cause.constraint === 'case_event_school_lesson_key') {
    throwDuplicateLesson()
  }
  throw error
}

async function requireAvailableEventType(tx: Transaction, observation: ObservationRow, eventType: string) {
  const [entry] = await tx
    .select({ archived: referenceEntry.archived, definition: referenceEntry.definition })
    .from(referenceEntry)
    .where(and(eq(referenceEntry.catalog, 'event_type'), eq(referenceEntry.code, eventType)))
    .for('share')
  if (entry?.archived) {
    throw badRequest({
      code: 'archived_event_type',
      message: 'Choose an active event type. This type is archived.',
    })
  }
  const isLesson = isSchoolLessonEventType(eventType)
  const definition = entry?.definition
  const caseTypes = definition && 'caseTypes' in definition ? definition.caseTypes : undefined
  if (
    (caseTypes && !caseTypes.some(caseType => caseType === observation.caseType)) ||
    (isLesson && observation.caseType !== 'pregnancy')
  ) {
    throw badRequest({
      code: 'event_type_case_mismatch',
      message: 'This event type is unavailable for this observation.',
    })
  }
  if (!isLesson) return
  const [existing] = await tx
    .select({ id: caseEvent.id })
    .from(caseEvent)
    .where(and(eq(caseEvent.caseId, observation.id), eq(caseEvent.eventType, eventType)))
  if (existing) throwDuplicateLesson()
}

function editableEvent(caseId: string, eventId: string) {
  return and(eq(caseEvent.caseId, caseId), eq(caseEvent.id, eventId), eq(caseEvent.source, 'manual'))
}

export function createEvent(
  db: Database,
  actor: Actor,
  workspaceId: string,
  cardId: string,
  caseId: string,
  input: EventInput,
) {
  return withObservation(db, actor, workspaceId, cardId, caseId, async (tx, observation) => {
    await requireAvailableEventType(tx, observation, input.eventType)
    const [created] = await tx
      .insert(caseEvent)
      .values({ ...input, caseId })
      .returning({ id: caseEvent.id })
      .catch(error => handleLessonConflict(error))
    return created
  })
}

export function editEvent(
  db: Database,
  actor: Actor,
  workspaceId: string,
  cardId: string,
  caseId: string,
  eventId: string,
  input: EventInput,
) {
  return withObservation(db, actor, workspaceId, cardId, caseId, async (tx, observation) => {
    const where = editableEvent(caseId, eventId)
    const [existing] = await tx.select({ eventType: caseEvent.eventType }).from(caseEvent).where(where).for('update')
    if (!existing) throw notFound('This editable event is unavailable.')
    if (input.eventType !== existing.eventType) await requireAvailableEventType(tx, observation, input.eventType)
    await tx
      .update(caseEvent)
      .set(input)
      .where(where)
      .catch(error => handleLessonConflict(error))
  })
}

export function deleteEvent(
  db: Database,
  actor: Actor,
  workspaceId: string,
  cardId: string,
  caseId: string,
  eventId: string,
) {
  return withObservation(db, actor, workspaceId, cardId, caseId, async tx => {
    const [removed] = await tx.delete(caseEvent).where(editableEvent(caseId, eventId)).returning({ id: caseEvent.id })
    if (!removed) throw notFound('This editable event is unavailable.')
  })
}
