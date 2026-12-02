import { z } from 'zod'
import { eventSources, eventStatuses, generalStatuses } from '../db/clinical-data.js'
import {
  deliveryOutcome,
  diagnoses,
  pregnancyCount,
  pregnancyStatuses,
  referenceGestation,
  rhFactors,
} from '../specialties/obgyn/clinical-data.js'
import { cardCustomFields, noteResponse } from './patient-write-contract.js'

export const cohorts = ['active', 'high-risk', 'outcomes', 'monitoring', 'all'] as const
export const sortFields = ['name', 'registration', 'birth', 'gestation'] as const
export const directions = ['asc', 'desc'] as const

export const patientListQuery = z.object({
  cohort: z.enum(cohorts).optional(),
  search: z.string().trim().default(''),
  sort: z.enum(sortFields).default('name'),
  direction: z.enum(directions).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().trim().min(1).max(1024).optional(),
})

const date = z.iso.date()
const uuid = z.uuid()
const text = z.string().nullable()
const count = z.int().nonnegative()
const nullableDate = date.nullable()

const patientIdentity = z.object({
  id: uuid,
  lastName: text,
  firstName: text,
  patronymic: text,
  birthDate: nullableDate,
  localRecordNumber: text,
})

const observationBase = z.object({
  id: uuid,
  reason: text,
})

const generalObservation = observationBase.extend({
  caseType: z.literal('general'),
  status: z.enum(generalStatuses),
})

const pregnancyObservation = observationBase.extend({
  caseType: z.literal('pregnancy'),
  status: z.enum(pregnancyStatuses),
  highRisk: z.boolean(),
  regDate: nullableDate,
  outcomeDate: nullableDate,
  timeline: z
    .object({
      gestation: z.object({ weeks: count, days: count }).nullable(),
      gestationDate: nullableDate,
      edd: date,
      leaveStart: nullableDate,
      leaveEnd: nullableDate,
    })
    .nullable(),
})

const observation = z.discriminatedUnion('caseType', [generalObservation, pregnancyObservation])

const patientRow = patientIdentity.extend({
  age: count.nullable(),
  observation: observation.nullable(),
})

export const patientListResponse = z.object({
  asOf: date,
  totalCards: count,
  matchedCards: count,
  rows: z.array(patientRow),
  nextCursor: z.string().nullable(),
})

const event = z.object({
  id: uuid,
  eventType: z.string(),
  source: z.enum(eventSources),
  status: z.enum(eventStatuses).nullable(),
  referenceDate: nullableDate,
  referralDate: nullableDate,
  targetStartDate: nullableDate,
  targetEndDate: nullableDate,
  scheduledDate: nullableDate,
  scheduledTime: text,
  actualStartDate: nullableDate,
  actualEndDate: nullableDate,
  notes: text,
  result: text,
  specialist: text,
})

const observationDetailFields = {
  age: count.nullable(),
  tags: z.array(z.string()),
  diagnoses,
  events: z.array(event),
}

const observationDetail = z.discriminatedUnion('caseType', [
  generalObservation.extend(observationDetailFields),
  pregnancyObservation.extend({
    ...observationDetailFields,
    regWeeks: count.nullable(),
    regDays: count.nullable(),
    fetusCount: pregnancyCount,
    chorionCount: pregnancyCount.nullable(),
    previousCsCount: count.nullable(),
    referenceGestation: referenceGestation.nullable(),
    deliveryOutcome: deliveryOutcome.nullable(),
    calculatedGestationAtDelivery: z.object({ weeks: count, days: count }).nullable(),
  }),
])

export const patientResponse = patientIdentity.extend({
  asOf: date,
  personId: uuid,
  notes: z.array(noteResponse),
  linkedCards: z.array(z.object({ cardId: uuid, workspaceId: uuid, workspaceName: z.string() })),
  age: count.nullable(),
  surnameHistory: z.array(z.string()),
  phone: text,
  customFields: cardCustomFields,
  obgyn: z.object({ rhFactor: z.enum(rhFactors) }).nullable(),
  tags: z.array(z.string()),
  current: z.array(observationDetail),
  history: z.array(observationDetail),
})

export const deletedPatientsResponse = z.array(patientIdentity.extend({ deletedAt: z.iso.datetime() }))
export type DeletedPatients = z.infer<typeof deletedPatientsResponse>

export type PatientList = z.infer<typeof patientListResponse>
export type PatientListQuery = z.infer<typeof patientListQuery>
export type PatientDetail = z.infer<typeof patientResponse>
export type Observation = z.infer<typeof observation>
