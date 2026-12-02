import { z } from 'zod'
import { eventStatuses, generalStatuses } from '../db/clinical-data.js'
import { isSchoolLessonEventType } from '../db/references-data.js'
import { attachmentTypes, maxCardCustomFields, noteVisibilities } from '../db/schema.js'
import {
  deliveryOutcome,
  diagnoses,
  pregnancyCount,
  pregnancyStatuses,
  rhFactors,
} from '../specialties/obgyn/clinical-data.js'

const uuid = z.uuid()
const date = z.iso.date()
const nullableDate = date.nullable()
const name = z.string().trim().min(1).max(200)
const optionalName = name.nullable()
const text = z.string().max(32_000)
const nullableText = text.nullable()
const shortText = z.string().trim().min(1).max(200).nullable()
const tags = z.array(z.string().trim().min(1).max(120)).max(100)

export const idResponse = z.object({ id: uuid })
export const personInput = z.strictObject({
  lastName: name,
  firstName: name,
  patronymic: optionalName.optional(),
  birthDate: date,
})
const personFields = personInput.partial().extend({
  lastName: optionalName,
  firstName: optionalName,
  birthDate: nullableDate,
  patronymic: optionalName,
  surnameHistory: z.array(name).max(100),
})
export const personResponse = personFields.extend({ id: uuid })
export const peopleResponse = z.array(personResponse)
const personEditorFields = personFields.extend({ contactPhone: shortText })
const historicalPhone = z.object({ number: z.string(), primary: z.boolean() })
const personAuditFields = personEditorFields.extend({ phones: z.array(historicalPhone) })
export const personChangeResponse = z.object({
  id: uuid,
  authorName: z.string(),
  createdAt: z.iso.datetime(),
  before: personAuditFields.partial(),
  after: personAuditFields.partial(),
})
export const personEditorResponse = personEditorFields.extend({ id: uuid, history: z.array(personChangeResponse) })
export const personEditInput = personEditorFields.partial({ contactPhone: true }).strict()
export const peopleSearch = z.strictObject({ search: z.string().trim().min(1).max(200) })

export const ownPersonResponse = z.object({
  person: personResponse,
  cardId: uuid,
  workspaceId: uuid,
  workspaceName: z.string(),
  localRecordNumber: nullableText,
})
export const ownPeopleResponse = z.array(ownPersonResponse)

export const personLink = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('new'), person: personInput }),
  z.strictObject({
    kind: z.literal('existing'),
    id: uuid,
    match: personInput.optional(),
  }),
])
export const cardCustomFields = z
  .array(
    z.strictObject({
      label: name,
      value: z.string().trim().min(1).max(32_000),
    }),
  )
  .max(maxCardCustomFields)
export const cardEditInput = z.strictObject({
  localRecordNumber: shortText,
  customFields: cardCustomFields.optional(),
  tags,
  rhFactor: z.enum(rhFactors).nullable(),
})
export const existingPersonSelection = z.strictObject({ id: uuid, match: personInput.optional() })
export const patientEditorResponse = z.strictObject({
  profile: personEditorFields.extend({ id: uuid }),
  canEditProfile: z.boolean(),
  sharedAcrossJournals: z.boolean(),
})
export const patientEditorInput = z.strictObject({
  expectedPersonId: uuid,
  link: existingPersonSelection.optional(),
  profile: personEditInput.partial().optional(),
  card: cardEditInput.partial(),
})
const conflictCard = z.object({
  id: uuid,
  person: personResponse,
  localRecordNumber: nullableText,
  deleted: z.boolean(),
})
export const deletedCardConflictResponse = z.object({
  statusCode: z.literal(409),
  code: z.literal('patient_card_deleted'),
  message: z.string(),
  cardId: uuid,
})
export const cardConflictResponse = z.object({
  statusCode: z.literal(409),
  code: z.literal('card_link_conflict'),
  message: z.string(),
  original: conflictCard,
  conflicting: conflictCard,
})

const caseFields = { reason: nullableText.optional(), tags: tags.optional() }
export const observationInput = z.discriminatedUnion('caseType', [
  z.strictObject({ ...caseFields, caseType: z.literal('general'), status: z.enum(generalStatuses) }),
  z.strictObject({
    ...caseFields,
    caseType: z.literal('pregnancy'),
    status: z.enum(pregnancyStatuses),
    highRisk: z.boolean().default(false),
    previousCsCount: z.int().min(0).max(32767).nullable(),
    regDate: nullableDate,
    regWeeks: z.int().min(0).max(45).nullable(),
    regDays: z.int().min(0).max(6).nullable(),
    fetusCount: pregnancyCount.default(1),
    chorionCount: pregnancyCount.nullable(),
    outcomeDate: nullableDate.optional(),
  }),
])
export const diagnosesInput = z.strictObject({ diagnoses })
export const pregnancyDeliveryInput = deliveryOutcome
export const eventInput = z
  .strictObject({
    eventType: z.string().trim().min(1).max(200),
    status: z.enum(eventStatuses).nullable(),
    referenceDate: nullableDate.optional(),
    referralDate: nullableDate,
    targetStartDate: nullableDate,
    targetEndDate: nullableDate,
    scheduledDate: nullableDate,
    scheduledTime: z.iso.time().nullable(),
    actualStartDate: nullableDate,
    actualEndDate: nullableDate,
    notes: nullableText,
    result: nullableText,
    specialist: shortText,
  })
  .refine(value => !value.scheduledTime || Boolean(value.scheduledDate))
  .refine(
    value =>
      !isSchoolLessonEventType(value.eventType) || (value.status === 'completed' && value.actualStartDate !== null),
    { message: 'A school lesson requires completed status and an attendance date.' },
  )
  .refine(
    value => !value.targetEndDate || Boolean(value.targetStartDate && value.targetStartDate <= value.targetEndDate),
  )
  .refine(
    value => !value.actualEndDate || Boolean(value.actualStartDate && value.actualStartDate <= value.actualEndDate),
  )

export const noteInput = z.strictObject({ visibility: z.enum(noteVisibilities), text })
export const attachmentUploadIntentInput = z.strictObject({
  fileName: z.string().min(1).max(1000),
  byteSize: z.int(),
  replaceFileId: uuid.optional(),
})
export const attachmentUploadIntentResponse = z.object({
  uploadToken: z.string(),
  uploadUrl: z.string(),
  method: z.literal('PUT'),
  headers: z.record(z.string(), z.string()),
})
export const attachmentCommitInput = z.strictObject({
  uploadToken: z.string().min(1),
})
export const attachmentResponse = z.object({
  id: uuid,
  fileName: z.string(),
  mediaType: z.enum(attachmentTypes),
  byteSize: z.int().positive(),
})
export const noteResponse = z.object({
  id: uuid,
  visibility: z.enum(noteVisibilities),
  text: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  attachments: z.array(attachmentResponse),
})
