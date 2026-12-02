import { and, eq, inArray } from 'drizzle-orm'
import type { z } from 'zod'
import type { Database, Transaction } from '../db/database.js'
import type { DiagnosisDefinition } from '../db/references-data.js'
import { caseEvent, patientCard, patientCase, referenceEntry } from '../db/schema.js'
import { badRequest, notFound } from '../http-error.js'
import { referenceScope, type Specialty } from '../references/reference-scope.js'
import { specialtyProfiles } from '../specialties/profiles.js'
import type { Actor } from '../workspaces/workspace-operations.js'
import { type ClinicalFinding, type DiagnosisItem, diagnosisKey } from './clinical-finding-contract.js'
import { readClinicalFindings, replaceClinicalFindings } from './clinical-findings.js'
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
type WorkspaceAccess = Awaited<ReturnType<typeof requireWritableWorkspace>>

export function withCard<T>(
  db: Database,
  actor: Actor,
  workspaceId: string,
  cardId: string,
  action: (tx: Transaction, workspace: WorkspaceAccess) => Promise<T>,
) {
  return db.transaction(async tx => {
    const workspace = await requireWritableWorkspace(tx, actor, workspaceId)
    await requireCard(tx, workspaceId, cardId)
    return action(tx, workspace)
  })
}

export function withObservation<T>(
  db: Database,
  actor: Actor,
  workspaceId: string,
  cardId: string,
  caseId: string,
  action: (tx: Transaction, row: ObservationRow, workspace: WorkspaceAccess) => Promise<T>,
) {
  return withCard(db, actor, workspaceId, cardId, async (tx, workspace) => {
    const item = await requireObservation(tx, cardId, caseId)
    return action(tx, item, workspace)
  })
}

export async function updateCardFields(tx: Transaction, cardId: string, input: Partial<CardEditInput>) {
  if (Object.keys(input).length) await tx.update(patientCard).set(input).where(eq(patientCard.id, cardId))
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

export function createObservation(
  db: Database,
  actor: Actor,
  workspaceId: string,
  cardId: string,
  input: ObservationInput,
) {
  return withCard(db, actor, workspaceId, cardId, async (tx, workspace) => {
    const profile = specialtyProfiles[workspace.specialty]
    const { caseType, reason, tags } = input
    if (workspace.defaultCaseType !== caseType || !profile.caseTypes.some(type => type === caseType)) {
      throw badRequest('This observation type is unavailable in the workspace.')
    }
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
    await profile.saveObservation(tx, created.id, input)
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
  return withObservation(db, actor, workspaceId, cardId, caseId, async (tx, observation, workspace) => {
    if (input.caseType !== observation.caseType) throw badRequest('The observation type cannot be changed.')
    const { tags, reason } = input
    await tx
      .update(patientCase)
      .set({
        tags: tags ?? observation.tags,
        reason: reason === undefined ? observation.reason : reason,
        generalStatus: input.caseType === 'general' ? input.status : null,
      })
      .where(eq(patientCase.id, caseId))
    await specialtyProfiles[workspace.specialty].saveObservation(tx, caseId, input)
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
      if (item.denominator !== undefined || (item.value !== undefined && item.text !== undefined)) {
        throw badRequest('Choose a diagnosis option or enter a text clarification.')
      }
      if (item.value !== undefined) {
        const validOption = definition.options?.some(option => option.value === item.value)
        if (!validOption) {
          throw badRequest('Choose a valid diagnosis parameter value.')
        }
        return { code: item.code, value: item.value }
      }
      return item.text !== undefined ? { code: item.code, text: item.text } : { code: item.code }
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
  return withObservation(db, actor, workspaceId, cardId, caseId, async (tx, observation, workspace) => {
    await specialtyProfiles[workspace.specialty].validateFetusFindings(tx, observation, diagnoses)
    const dictionaryItems = diagnoses.filter(item => item.code !== 'other')
    const dictionaryCodes = dictionaryItems.map(item => item.code)
    if (new Set(dictionaryItems.map(diagnosisKey)).size !== dictionaryItems.length) {
      throw badRequest({
        statusCode: 400,
        code: 'duplicate_diagnosis',
        message: 'Each diagnosis can appear only once for the same fetus or observation.',
      })
    }

    const previousFindings = (await readClinicalFindings(tx, [caseId])).get(caseId) ?? []
    const previousByCode = new Map(previousFindings.map(item => [diagnosisKey(item), item]))
    const catalogEntries = dictionaryCodes.length
      ? await tx
          .select()
          .from(referenceEntry)
          .where(
            and(
              eq(referenceEntry.catalog, 'diagnosis'),
              inArray(referenceEntry.code, dictionaryCodes),
              referenceScope(workspace.specialty),
            ),
          )
          .for('share')
      : []
    const byCode = new Map(catalogEntries.map(entry => [entry.code, entry]))

    const normalized: ClinicalFinding[] = diagnoses.map(item => {
      if (item.code === 'other') {
        if (!item.text || item.value !== undefined || item.denominator !== undefined) {
          throw badRequest('A free-text diagnosis requires non-empty text.')
        }
        return { code: 'other', kind: 'note', text: item.text }
      }
      const previous = previousByCode.get(diagnosisKey(item))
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
      return {
        ...validateDiagnosisEntry(item, entry, Boolean(previous)),
        ...(item.fetusNumber === undefined ? {} : { fetusNumber: item.fetusNumber }),
        kind: previous?.kind ?? entry.findingKind ?? 'diagnosis',
      }
    })

    await replaceClinicalFindings(tx, caseId, normalized)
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
  return withObservation(db, actor, workspaceId, cardId, caseId, (tx, observation, workspace) =>
    specialtyProfiles[workspace.specialty].recordDelivery(tx, observation, input),
  )
}

function throwDuplicateLesson(): never {
  throw badRequest({
    statusCode: 400,
    code: 'duplicate_school_lesson',
    message: 'This school lesson is already recorded.',
  })
}

function handleUniqueEventConflict(error: unknown): never {
  const cause = (error as { cause?: { code?: string; constraint?: string } }).cause
  if (cause?.code === '23505' && cause.constraint === 'case_event_unique_key') {
    throwDuplicateLesson()
  }
  throw error
}

async function requireAvailableEventType(
  tx: Transaction,
  specialty: Specialty,
  observation: ObservationRow,
  eventType: string,
) {
  const [entry] = await tx
    .select({ id: referenceEntry.id, archived: referenceEntry.archived, definition: referenceEntry.definition })
    .from(referenceEntry)
    .where(and(eq(referenceEntry.catalog, 'event_type'), eq(referenceEntry.code, eventType)))
    .for('share')
  if (entry?.archived) {
    throw badRequest({
      code: 'archived_event_type',
      message: 'Choose an active event type. This type is archived.',
    })
  }
  const definition = entry?.definition
  const caseTypes = definition && 'caseTypes' in definition ? definition.caseTypes : undefined
  const [available] = entry
    ? await tx
        .select({ id: referenceEntry.id })
        .from(referenceEntry)
        .where(and(eq(referenceEntry.id, entry.id), referenceScope(specialty)))
    : []
  if ((entry && !available) || (caseTypes && !caseTypes.some(caseType => caseType === observation.caseType))) {
    throw badRequest({
      code: 'event_type_case_mismatch',
      message: 'This event type is unavailable for this observation.',
    })
  }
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
  return withObservation(db, actor, workspaceId, cardId, caseId, async (tx, observation, workspace) => {
    await requireAvailableEventType(tx, workspace.specialty, observation, input.eventType)
    const uniqueKey = specialtyProfiles[workspace.specialty].eventUniqueKey(observation.caseType, input)
    const [created] = await tx
      .insert(caseEvent)
      .values({ ...input, caseId, uniqueKey })
      .returning({ id: caseEvent.id })
      .catch(error => handleUniqueEventConflict(error))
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
  return withObservation(db, actor, workspaceId, cardId, caseId, async (tx, observation, workspace) => {
    const where = editableEvent(caseId, eventId)
    const [existing] = await tx.select({ eventType: caseEvent.eventType }).from(caseEvent).where(where).for('update')
    if (!existing) throw notFound('This editable event is unavailable.')
    if (input.eventType !== existing.eventType) {
      await requireAvailableEventType(tx, workspace.specialty, observation, input.eventType)
    }
    const uniqueKey = specialtyProfiles[workspace.specialty].eventUniqueKey(observation.caseType, input)
    await tx
      .update(caseEvent)
      .set({ ...input, uniqueKey })
      .where(where)
      .catch(error => handleUniqueEventConflict(error))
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
