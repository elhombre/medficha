import { and, desc, eq, getTableColumns, isNull } from 'drizzle-orm'
import type { z } from 'zod'
import type { Database, Transaction } from '../db/database.js'
import { type PersonValues, patientCard, person, personChange, user, workspace } from '../db/schema.js'
import { badRequest, conflict, forbidden, notFound } from '../http-error.js'
import { registryAdmin, requireRegistryAdmin } from '../workspaces/registry-access.js'
import type { Actor } from '../workspaces/workspace-operations.js'
import { requireCard, requireWorkspace, requireWritableWorkspace } from './patient-access.js'
import { ageOn, normalize, today } from './patient-display.js'
import { ownPersonSearchSql, personNameOrder, personSearchSql } from './patient-search-sql.js'
import { updateCardFields } from './patient-write.js'
import type {
  existingPersonSelection,
  patientEditorInput,
  personEditInput,
  personInput,
  personLink,
  registryPersonEditInput,
} from './patient-write-contract.js'
import { readPersonClinical, updatePersonClinical } from './person-clinical.js'

const { createdByUserId, contactPhone, ...personFields } = getTableColumns(person)
type PersonInput = z.infer<typeof personInput>
type PersonLink = z.infer<typeof personLink>
type PersonSelection = z.infer<typeof existingPersonSelection>
type PatientEdit = z.infer<typeof patientEditorInput>
type PublicPerson = Omit<PersonValues, 'contactPhone'> & { id: string }

const personName = (value: string | null | undefined) => normalize(value ?? '')
const sameIdentity = (record: PublicPerson, input: PersonInput) =>
  record.birthDate === input.birthDate &&
  personName(record.firstName) === personName(input.firstName) &&
  personName(record.patronymic) === personName(input.patronymic) &&
  [record.lastName, ...record.surnameHistory].some(name => personName(name) === personName(input.lastName))

const ownCards = (db: Pick<Database, 'select'>, actor: Actor, personId?: string, includeDeleted = false) =>
  db
    .select({
      person: personFields,
      cardId: patientCard.id,
      workspaceId: patientCard.workspaceId,
      workspaceName: workspace.name,
      localRecordNumber: patientCard.localRecordNumber,
    })
    .from(patientCard)
    .innerJoin(person, eq(patientCard.personId, person.id))
    .innerJoin(workspace, eq(patientCard.workspaceId, workspace.id))
    .where(
      and(
        eq(workspace.ownerId, actor.id),
        personId ? eq(person.id, personId) : undefined,
        includeDeleted ? undefined : isNull(patientCard.deletedAt),
      ),
    )
    .orderBy(...personNameOrder, person.id, workspace.id)

export function searchOwnPeople(db: Database, actor: Actor, workspaceId: string, search: string) {
  return db.transaction(async tx => {
    if (actor.role !== 'doctor') throw forbidden('Only doctors can search their patients.')
    await requireWorkspace(tx, actor, workspaceId)
    return tx
      .select({
        person: personFields,
        cardId: patientCard.id,
        workspaceId: patientCard.workspaceId,
        workspaceName: workspace.name,
        localRecordNumber: patientCard.localRecordNumber,
      })
      .from(patientCard)
      .innerJoin(person, eq(patientCard.personId, person.id))
      .innerJoin(workspace, eq(patientCard.workspaceId, workspace.id))
      .where(and(eq(workspace.ownerId, actor.id), isNull(patientCard.deletedAt), ownPersonSearchSql(search)))
      .orderBy(...personNameOrder, person.id, workspace.id)
      .limit(30)
  })
}

export function matchPeople(db: Database, actor: Actor, workspaceId: string, input: PersonInput) {
  return db.transaction(async tx => {
    if (actor.role !== 'doctor') throw forbidden('Only doctors can look for matching people.')
    await requireWorkspace(tx, actor, workspaceId)
    const rows = await tx
      .select(personFields)
      .from(person)
      .where(eq(person.birthDate, input.birthDate))
      .orderBy(person.id)
    return rows.filter(row => sameIdentity(row, input))
  })
}

async function resolvePerson(tx: Transaction, actor: Actor, link: PersonLink) {
  if (link.kind === 'new') {
    const [created] = await tx
      .insert(person)
      .values({ ...link.person, createdByUserId: actor.id })
      .returning(personFields)
    return created
  }

  return (await resolveExistingPerson(tx, actor, link, 'key share')).profile
}

async function loadPerson(tx: Transaction, id: string, lock?: 'key share' | 'share' | 'update') {
  const query = tx.select({ profile: personFields, contactPhone }).from(person).where(eq(person.id, id))
  const [record] = await (lock ? query.for(lock) : query)
  if (!record) throw notFound('This person is unavailable.')
  return record
}

async function resolveExistingPerson(
  tx: Transaction,
  actor: Actor,
  selection: PersonSelection,
  lock?: 'key share' | 'update',
) {
  const record = await loadPerson(tx, selection.id, lock)
  const owned = await ownCards(tx, actor, record.profile.id, true)
  if (!owned.length && !(selection.match && sameIdentity(record.profile, selection.match))) {
    throw notFound('This person could not be selected.')
  }
  return record
}

function requireAgeForNewCard(birthDate: string | null, minimumAge: number) {
  if (birthDate === null) {
    if (minimumAge === 0) return
    throw badRequest({
      statusCode: 400,
      code: 'patient_birth_date_required',
      message: 'Enter a birth date to create a patient card.',
    })
  }

  const age = ageOn(birthDate, today())
  if (age === null) {
    throw badRequest({
      statusCode: 400,
      code: 'patient_future_birth_date',
      message: 'The birth date cannot be in the future.',
    })
  }
  if (age < minimumAge) {
    throw badRequest({
      statusCode: 400,
      code: 'patient_minimum_age',
      minimumAge,
      message: 'The patient does not meet the minimum age to create a card.',
    })
  }
}

export function createPatient(db: Database, actor: Actor, workspaceId: string, link: PersonLink) {
  return db.transaction(async tx => {
    const { minimumPatientAge } = await requireWritableWorkspace(tx, actor, workspaceId)
    const profile = await resolvePerson(tx, actor, link)
    const filter = and(eq(patientCard.workspaceId, workspaceId), eq(patientCard.personId, profile.id))
    const [existing] = await tx
      .select({ id: patientCard.id, deletedAt: patientCard.deletedAt })
      .from(patientCard)
      .where(filter)
    if (existing?.deletedAt) {
      throw conflict({
        statusCode: 409,
        code: 'patient_card_deleted',
        message: 'Restore the deleted card for this patient.',
        cardId: existing.id,
      })
    }
    if (existing) return { id: existing.id }
    requireAgeForNewCard(profile.birthDate, minimumPatientAge)
    const [created] = await tx
      .insert(patientCard)
      .values({ workspaceId, personId: profile.id })
      .returning({ id: patientCard.id })
    return created
  })
}

async function requireAvailableLink(tx: Transaction, card: typeof patientCard.$inferSelect, profile: PublicPerson) {
  const [conflicting] = await tx
    .select({ id: patientCard.id, localRecordNumber: patientCard.localRecordNumber, deletedAt: patientCard.deletedAt })
    .from(patientCard)
    .where(and(eq(patientCard.workspaceId, card.workspaceId), eq(patientCard.personId, profile.id)))
  if (conflicting) {
    const [original] = await tx.select(personFields).from(person).where(eq(person.id, card.personId))
    throw conflict({
      statusCode: 409,
      code: 'card_link_conflict',
      message: 'This person already has a card in this workspace.',
      original: { id: card.id, person: original, localRecordNumber: card.localRecordNumber, deleted: false },
      conflicting: {
        id: conflicting.id,
        localRecordNumber: conflicting.localRecordNumber,
        person: profile,
        deleted: Boolean(conflicting.deletedAt),
      },
    })
  }
}

async function profileAccess(tx: Transaction, actor: Actor, profileId: string, workspaceId: string, lockAdmin = false) {
  const links = await tx
    .select({ workspaceId: workspace.id, ownerId: workspace.ownerId })
    .from(patientCard)
    .innerJoin(workspace, eq(workspace.id, patientCard.workspaceId))
    .where(eq(patientCard.personId, profileId))
  const otherOwner = links.some(link => link.ownerId !== actor.id)
  return {
    canEditProfile: !otherOwner || (await registryAdmin(tx, actor, lockAdmin)),
    sharedAcrossJournals: new Set([...links.map(link => link.workspaceId), workspaceId]).size > 1,
    hasOwnCard: links.some(link => link.ownerId === actor.id),
  }
}

export function readPatientEditor(
  db: Database,
  actor: Actor,
  workspaceId: string,
  cardId: string,
  selection?: PersonSelection,
) {
  return db.transaction(
    async tx => {
      if (actor.role !== 'doctor') throw forbidden('Only the owner can edit this card.')
      await requireWorkspace(tx, actor, workspaceId)
      const card = await requireCard(tx, workspaceId, cardId)
      const { profile, contactPhone } = selection
        ? await resolveExistingPerson(tx, actor, selection)
        : await loadPerson(tx, card.personId)
      if (profile.id !== card.personId) await requireAvailableLink(tx, card, profile)
      const { canEditProfile, sharedAcrossJournals, hasOwnCard } = await profileAccess(
        tx,
        actor,
        profile.id,
        workspaceId,
      )
      return {
        profile: { ...profile, contactPhone: canEditProfile || hasOwnCard ? contactPhone : null },
        clinical: canEditProfile || hasOwnCard ? await readPersonClinical(tx, profile.id) : { rhFactor: null },
        canEditProfile,
        sharedAcrossJournals,
      }
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  )
}

export function savePatientEditor(db: Database, actor: Actor, workspaceId: string, cardId: string, input: PatientEdit) {
  return db.transaction(async tx => {
    await requireWritableWorkspace(tx, actor, workspaceId)
    const card = await requireCard(tx, workspaceId, cardId)
    if (card.personId !== input.expectedPersonId) {
      throw conflict('The patient linked to this card changed.')
    }

    // Card creation and relinking acquire a lock on the destination profile before adding an association.
    // Keep that association set stable while checking ownership and editing the profile.
    const target = input.link
      ? await resolveExistingPerson(tx, actor, input.link, 'update')
      : input.profile || input.clinical
        ? await loadPerson(tx, card.personId, 'update')
        : null

    if (target && target.profile.id !== card.personId) await requireAvailableLink(tx, card, target.profile)
    if (target && (input.clinical || (input.profile && Object.keys(input.profile).length))) {
      const { canEditProfile } = await profileAccess(tx, actor, target.profile.id, workspaceId, true)
      if (!canEditProfile) {
        throw forbidden({
          statusCode: 403,
          code: 'shared_profile_read_only',
          message: 'Contact the registry administrator to edit this shared profile.',
        })
      }
      if (input.profile) {
        await updateProfile(tx, actor, { ...target.profile, contactPhone: target.contactPhone }, input.profile)
      }
      if (input.clinical) await updatePersonClinical(tx, actor, target.profile.id, input.clinical.rhFactor)
    }
    if (target && target.profile.id !== card.personId) {
      await tx.update(patientCard).set({ personId: target.profile.id }).where(eq(patientCard.id, cardId))
    }
    await updateCardFields(tx, cardId, input.card)
  })
}

export function searchPeople(db: Database, actor: Actor, search: string) {
  return db.transaction(async tx => {
    await requireRegistryAdmin(tx, actor)
    return tx
      .select(personFields)
      .from(person)
      .where(personSearchSql(search))
      .orderBy(...personNameOrder, person.id)
      .limit(50)
  })
}

export function readPerson(db: Database, actor: Actor, personId: string) {
  return db.transaction(async tx => {
    await requireRegistryAdmin(tx, actor)
    const { profile, contactPhone } = await loadPerson(tx, personId, 'share')
    const history = await tx
      .select({
        id: personChange.id,
        authorName: user.name,
        createdAt: personChange.createdAt,
        before: personChange.before,
        after: personChange.after,
      })
      .from(personChange)
      .innerJoin(user, eq(personChange.authorId, user.id))
      .where(eq(personChange.personId, personId))
      .orderBy(desc(personChange.createdAt), desc(personChange.id))
    return {
      ...profile,
      contactPhone,
      clinical: await readPersonClinical(tx, personId),
      history: history.map(change => ({ ...change, createdAt: change.createdAt.toISOString() })),
    }
  })
}

function changedValues(before: PersonValues, after: PersonValues) {
  const previous: Partial<PersonValues> = {}
  const current: Partial<PersonValues> = {}
  function include<Key extends keyof PersonValues>(key: Key) {
    if (JSON.stringify(before[key]) === JSON.stringify(after[key])) return
    previous[key] = before[key]
    current[key] = after[key]
  }
  for (const key of ['lastName', 'firstName', 'patronymic', 'birthDate', 'surnameHistory', 'contactPhone'] as const)
    include(key)
  return { previous, current }
}

async function updateProfile(
  tx: Transaction,
  actor: Actor,
  profile: PublicPerson & Pick<PersonValues, 'contactPhone'>,
  values: Partial<z.infer<typeof personEditInput>>,
) {
  const lastName = values.lastName === undefined ? profile.lastName : values.lastName
  const surnameHistory = values.surnameHistory ?? profile.surnameHistory
  if (values.lastName !== undefined || values.surnameHistory !== undefined) {
    const names = [lastName, ...surnameHistory].map(personName)
    if (!lastName || new Set(names).size !== names.length) {
      throw badRequest({
        statusCode: 400,
        code: 'patient_surnames_invalid',
        fields: ['profile.lastName', 'profile.surnameHistory'],
        message: 'Choose one current surname and remove duplicate surnames.',
      })
    }
  }
  if (values.birthDate && ageOn(values.birthDate, today()) === null) {
    throw badRequest({
      statusCode: 400,
      code: 'patient_future_birth_date',
      fields: ['profile.birthDate'],
      message: 'The birth date cannot be in the future.',
    })
  }
  const { previous, current } = changedValues(profile, { ...profile, ...values })
  if (Object.keys(current).length) {
    await tx.update(person).set(current).where(eq(person.id, profile.id))
    await tx.insert(personChange).values({ personId: profile.id, authorId: actor.id, before: previous, after: current })
  }
}

export function editPerson(
  db: Database,
  actor: Actor,
  personId: string,
  { clinical, ...values }: z.infer<typeof registryPersonEditInput>,
) {
  return db.transaction(async tx => {
    await requireRegistryAdmin(tx, actor)
    const { profile, contactPhone } = await loadPerson(tx, personId, 'update')
    await updateProfile(tx, actor, { ...profile, contactPhone }, values)
    if (clinical) await updatePersonClinical(tx, actor, personId, clinical.rhFactor)
    return { id: personId }
  })
}
