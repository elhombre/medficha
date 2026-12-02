import { z } from 'zod'
import { deliveryOutcome, pregnancyCount, pregnancyStatuses, referenceGestation, twinTypes } from './clinical-data.js'

const date = z.iso.date()
const nullableDate = date.nullable()
const count = z.int().nonnegative()
const writePregnancyCount = pregnancyCount.max(10)

export const pregnancySummaryFields = {
  caseType: z.literal('pregnancy'),
  status: z.enum(pregnancyStatuses),
  highRisk: z.boolean(),
  fetusCount: pregnancyCount,
  chorionCount: pregnancyCount.nullable(),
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
}

export const pregnancyDetailFields = {
  regWeeks: count.nullable(),
  regDays: count.nullable(),
  twinType: z.enum(twinTypes).nullable(),
  conjoinedTwins: z.boolean(),
  previousCsCount: count.nullable(),
  referenceGestation: referenceGestation.nullable(),
  deliveryOutcome: deliveryOutcome.nullable(),
  calculatedGestationAtDelivery: z.object({ weeks: count, days: count }).nullable(),
}

export const pregnancyWriteFields = {
  caseType: z.literal('pregnancy'),
  status: z.enum(pregnancyStatuses),
  highRisk: z.boolean().optional(),
  previousCsCount: z.int().min(0).max(32767).nullable(),
  regDate: nullableDate,
  regWeeks: z.int().min(0).max(45).nullable(),
  regDays: z.int().min(0).max(6).nullable(),
  fetusCount: writePregnancyCount.default(1),
  chorionCount: writePregnancyCount.nullable(),
  twinType: z.enum(twinTypes).nullable().optional(),
  conjoinedTwins: z.boolean().optional(),
  deliveryDate: nullableDate.optional(),
  outcomeDate: nullableDate.optional(),
  referenceGestation: referenceGestation.nullable().optional(),
}
