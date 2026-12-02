import { sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import type { caseTypes, specialties } from '../workspaces/workspace-input.js'
import { clinicalFindingKinds, eventSources, eventStatuses, generalStatuses, rhFactors } from './clinical-data.js'
import type { ReferenceCatalog, ReferenceDefinition, ReferenceLabels } from './references-data.js'

export const roles = ['doctor', 'assistant'] as const
export const role = pgEnum('user_role', roles)
export const generalStatus = pgEnum('general_status', generalStatuses)
export const eventStatus = pgEnum('event_status', eventStatuses)
export const eventSource = pgEnum('event_source', eventSources)
export const clinicalRhFactor = pgEnum('clinical_rh_factor', rhFactors)
export const clinicalFindingKind = pgEnum('clinical_finding_kind', clinicalFindingKinds)

export const user = pgTable(
  'user',
  {
    id: text().primaryKey(),
    name: text().notNull(),
    email: text().notNull().unique(),
    emailVerified: boolean('email_verified').notNull().default(false),
    image: text(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    role: role().notNull(),
    isRegistryAdmin: boolean('is_registry_admin').notNull().default(false),
  },
  table => [
    uniqueIndex('one_registry_admin').on(table.isRegistryAdmin).where(sql`${table.isRegistryAdmin}`),
    check('registry_admin_is_doctor', sql`not ${table.isRegistryAdmin} or ${table.role} = 'doctor'`),
  ],
)

export const session = pgTable(
  'session',
  {
    id: text().primaryKey(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    token: text().notNull().unique(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  table => [index('session_user_idx').on(table.userId)],
)

export const account = pgTable(
  'account',
  {
    id: text().primaryKey(),
    providerId: text('provider_id').notNull(),
    accountId: text('account_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
    scope: text(),
    password: text(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  table => [
    unique('account_provider_account_key').on(table.providerId, table.accountId),
    index('account_user_idx').on(table.userId),
  ],
)

export const verification = pgTable(
  'verification',
  {
    id: text().primaryKey(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  table => [index('verification_identifier_idx').on(table.identifier)],
)

export const clinic = pgTable('clinic', {
  id: uuid().defaultRandom().primaryKey(),
  name: text().notNull().unique('clinic_name_key'),
  archived: boolean().notNull().default(false),
})

export const workspace = pgTable(
  'workspace',
  {
    id: uuid().defaultRandom().primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => user.id),
    name: text().notNull(),
    clinicId: uuid('clinic_id').references(() => clinic.id, { onDelete: 'restrict' }),
    minimumPatientAge: integer('minimum_patient_age').notNull().default(0),
    specialty: text().$type<(typeof specialties)[number]>().notNull(),
    defaultCaseType: text('default_case_type').$type<(typeof caseTypes)[number]>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  table => [
    index('workspace_owner_idx').on(table.ownerId),
    check('workspace_minimum_patient_age', sql`${table.minimumPatientAge} >= 0`),
  ],
)

export const assistantWorkspace = pgTable(
  'assistant_workspace',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => user.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
  },
  table => [index('assistant_workspace_workspace_idx').on(table.workspaceId)],
)

export const workspaceSelection = pgTable(
  'workspace_selection',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => user.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
  },
  table => [index('workspace_selection_workspace_idx').on(table.workspaceId)],
)

export const person = pgTable(
  'person',
  {
    id: uuid().defaultRandom().primaryKey(),
    lastName: text('last_name'),
    firstName: text('first_name'),
    patronymic: text(),
    surnameHistory: text('surname_history').array().notNull().default([]),
    birthDate: date('birth_date'),
    contactPhone: text('contact_phone'),
    createdByUserId: text('created_by_user_id')
      .notNull()
      .references(() => user.id),
  },
  table => [index('person_birth_date_idx').on(table.birthDate)],
)

export type PersonValues = Pick<
  typeof person.$inferSelect,
  'lastName' | 'firstName' | 'patronymic' | 'birthDate' | 'surnameHistory' | 'contactPhone'
>

// Older audit rows can contain the retired list of profile phone numbers.
type PersonAuditValues = PersonValues & { phones: { number: string; primary: boolean }[] }

export const personChange = pgTable(
  'person_change',
  {
    id: uuid().defaultRandom().primaryKey(),
    personId: uuid('person_id')
      .notNull()
      .references(() => person.id, { onDelete: 'cascade' }),
    authorId: text('author_id')
      .notNull()
      .references(() => user.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    before: jsonb().$type<Partial<PersonAuditValues>>().notNull(),
    after: jsonb().$type<Partial<PersonAuditValues>>().notNull(),
  },
  table => [index('person_change_person_idx').on(table.personId, table.createdAt)],
)

export const personClinical = pgTable('person_clinical', {
  personId: uuid('person_id')
    .primaryKey()
    .references(() => person.id, { onDelete: 'cascade' }),
  rhFactor: clinicalRhFactor('rh_factor'),
})

export const personClinicalChange = pgTable(
  'person_clinical_change',
  {
    id: uuid().defaultRandom().primaryKey(),
    personId: uuid('person_id')
      .notNull()
      .references(() => person.id, { onDelete: 'cascade' }),
    authorId: text('author_id')
      .notNull()
      .references(() => user.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    previousRhFactor: clinicalRhFactor('previous_rh_factor'),
    rhFactor: clinicalRhFactor('rh_factor'),
  },
  table => [index('person_clinical_change_person_idx').on(table.personId, table.createdAt)],
)

export const maxCardCustomFields = 5
export type CardCustomField = { label: string; value: string }

export const patientCard = pgTable(
  'patient_card',
  {
    id: uuid().defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    personId: uuid('person_id')
      .notNull()
      .references(() => person.id),
    localRecordNumber: text('local_record_number'),
    customFields: jsonb('custom_fields').$type<CardCustomField[]>().notNull().default([]),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    tags: text().array().notNull().default([]),
  },
  table => [
    unique('patient_card_workspace_person_key').on(table.workspaceId, table.personId),
    index('patient_card_person_idx').on(table.personId),
    check(
      'patient_card_custom_fields_limit',
      sql`case when jsonb_typeof(${table.customFields}) = 'array'
      then jsonb_array_length(${table.customFields}) <= ${sql.raw(String(maxCardCustomFields))} else false end`,
    ),
  ],
)

export const patientCase = pgTable(
  'patient_case',
  {
    id: uuid().defaultRandom().primaryKey(),
    patientCardId: uuid('patient_card_id')
      .notNull()
      .references(() => patientCard.id, { onDelete: 'cascade' }),
    caseType: text('case_type').notNull(),
    generalStatus: generalStatus('general_status'),
    reason: text(),
    tags: text().array().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  table => [
    index('patient_case_card_idx').on(table.patientCardId),
    unique('patient_case_id_type_key').on(table.id, table.caseType),
    check('patient_case_general_status', sql`(${table.caseType} = 'general') = (${table.generalStatus} is not null)`),
  ],
)

export const caseFinding = pgTable(
  'case_finding',
  {
    id: uuid().defaultRandom().primaryKey(),
    caseId: uuid('case_id')
      .notNull()
      .references(() => patientCase.id, { onDelete: 'cascade' }),
    position: integer().notNull(),
    code: text().notNull(),
    kind: clinicalFindingKind().notNull(),
    fetusNumber: integer('fetus_number'),
    note: text(),
  },
  table => [
    unique('case_finding_position_key').on(table.caseId, table.position),
    uniqueIndex('case_finding_code_key')
      .on(table.caseId, table.code, sql`coalesce(${table.fetusNumber}, 0)`)
      .where(sql`${table.kind} <> 'note'`),
    check('case_finding_fetus_number', sql`${table.fetusNumber} > 0`),
  ],
)

export const caseFindingDetail = pgTable('case_finding_detail', {
  findingId: uuid('finding_id')
    .primaryKey()
    .references(() => caseFinding.id, { onDelete: 'cascade' }),
  value: text(),
  denominator: bigint({ mode: 'number' }),
  text: text(),
})

export const caseEvent = pgTable(
  'case_event',
  {
    id: uuid().defaultRandom().primaryKey(),
    caseId: uuid('case_id')
      .notNull()
      .references(() => patientCase.id, { onDelete: 'cascade' }),
    eventType: text('event_type').notNull(),
    source: eventSource().notNull().default('manual'),
    status: eventStatus(),
    referenceDate: date('reference_date'),
    referralDate: date('referral_date'),
    targetStartDate: date('target_start_date'),
    targetEndDate: date('target_end_date'),
    scheduledDate: date('scheduled_date'),
    scheduledTime: time('scheduled_time'),
    actualStartDate: date('actual_start_date'),
    actualEndDate: date('actual_end_date'),
    notes: text(),
    result: text(),
    specialist: text(),
    uniqueKey: text('unique_key'),
  },
  table => [
    index('case_event_case_idx').on(table.caseId),
    uniqueIndex('case_event_system_type_key').on(table.caseId, table.eventType).where(sql`${table.source} = 'system'`),
    uniqueIndex('case_event_unique_key').on(table.caseId, table.uniqueKey),
    check(
      'case_event_system_target',
      sql`${table.source} <> 'system' or (
      ${table.status} is not distinct from 'target' and ${table.targetStartDate} is not null and
      ${table.referenceDate} is null and ${table.referralDate} is null and
      ${table.scheduledDate} is null and ${table.scheduledTime} is null and
      ${table.actualStartDate} is null and ${table.actualEndDate} is null
    )`,
    ),
    check('case_event_target_dates', sql`${table.targetEndDate} >= ${table.targetStartDate}`),
    check('case_event_actual_dates', sql`${table.actualEndDate} >= ${table.actualStartDate}`),
  ],
)

export const noteVisibilities = ['clinical', 'private'] as const
export const noteVisibility = pgEnum('note_visibility', noteVisibilities)

export const note = pgTable(
  'note',
  {
    id: uuid().defaultRandom().primaryKey(),
    cardId: uuid('card_id')
      .notNull()
      .references(() => patientCard.id, { onDelete: 'cascade' }),
    authorId: text('author_id')
      .notNull()
      .references(() => user.id),
    visibility: noteVisibility().notNull(),
    text: text().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  table => [index('note_card_idx').on(table.cardId)],
)

export const attachmentTypes = ['image/jpeg', 'image/png', 'application/pdf'] as const

export const attachment = pgTable(
  'attachment',
  {
    id: uuid().defaultRandom().primaryKey(),
    noteId: uuid('note_id')
      .notNull()
      .references(() => note.id, { onDelete: 'cascade' }),
    storageKey: uuid('storage_key').notNull().unique(),
    fileName: text('file_name').notNull(),
    mediaType: text('media_type').$type<(typeof attachmentTypes)[number]>().notNull(),
    byteSize: integer('byte_size').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  table => [index('attachment_note_idx').on(table.noteId)],
)

export const attachmentCleanup = pgTable('attachment_cleanup', {
  storageKey: uuid('storage_key').primaryKey(),
  after: timestamp({ withTimezone: true }).notNull().defaultNow(),
})

export const workspaceSeedImport = pgTable(
  'workspace_seed_import',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    digest: text().notNull(),
    cardCount: integer('card_count').notNull(),
    caseCount: integer('case_count').notNull(),
  },
  table => [primaryKey({ columns: [table.workspaceId, table.digest] })],
)

export const referenceEntry = pgTable(
  'reference_entry',
  {
    id: uuid().defaultRandom().primaryKey(),
    catalog: text().$type<ReferenceCatalog>().notNull(),
    specialty: text().$type<(typeof specialties)[number]>(),
    findingKind: clinicalFindingKind('finding_kind'),
    code: text().notNull(),
    labels: jsonb().$type<ReferenceLabels>().notNull(),
    definition: jsonb().$type<ReferenceDefinition>(),
    sortOrder: integer('sort_order').notNull().default(0),
    isSystem: boolean('is_system').notNull().default(false),
    archived: boolean().notNull().default(false),
  },
  table => [
    unique('reference_entry_catalog_code_key').on(table.catalog, table.code),
    index('reference_entry_catalog_idx').on(table.catalog, table.sortOrder),
    check(
      'reference_entry_catalog_check',
      sql`${table.catalog} in ('diagnosis', 'event_type', 'delivery_facility', 'specialist')`,
    ),
  ],
)

export const referenceEntrySpecialty = pgTable(
  'reference_entry_specialty',
  {
    referenceId: uuid('reference_id')
      .notNull()
      .references(() => referenceEntry.id, { onDelete: 'cascade' }),
    specialty: text().$type<(typeof specialties)[number]>().notNull(),
    options: jsonb().$type<{ suggestHighRisk?: boolean }>(),
  },
  table => [primaryKey({ columns: [table.referenceId, table.specialty] })],
)

export const clinicalDataTransfer = pgTable('clinical_data_transfer', {
  name: text().primaryKey(),
  transferredAt: timestamp('transferred_at', { withTimezone: true }).notNull().defaultNow(),
})
