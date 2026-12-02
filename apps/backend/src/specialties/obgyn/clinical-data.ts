import { z } from 'zod'

export const pregnancyStatuses = ['active', 'delivered', 'transferred', 'dropped', 'terminated'] as const
export const pregnancyCount = z.int().min(1).max(2_147_483_647)
export const rhFactors = ['positive', 'negative'] as const

export const gestationalAge = z.strictObject({
  weeks: z.int().min(0).max(45),
  days: z.int().min(0).max(6),
})

export const referenceGestation = gestationalAge.extend({
  date: z.iso.date().optional(),
  sourceNote: z.string().trim().min(1).optional(),
})

export const diagnosisItem = z.strictObject({
  code: z.string().trim().min(1).max(100),
  value: z.string().trim().min(1).max(200).optional(),
  denominator: z.int().positive().optional(),
  text: z.string().regex(/\S/u).max(32_000).optional(),
})

export const diagnoses = z.array(diagnosisItem).max(100)

export const deliveryMethods = ['vaginal', 'planned_cs', 'emergency_cs', 'cesarean'] as const

export const deliveryOutcome = z.strictObject({
  date: z.iso.date().optional(),
  gestation: gestationalAge.partial({ days: true }).optional(),
  facility: z.string().trim().min(1).optional(),
  method: z.enum(deliveryMethods).optional(),
  newborns: z
    .array(
      z.strictObject({
        sex: z.enum(['female', 'male']).optional(),
        weightGrams: z.int().positive().optional(),
        lengthCm: z.number().positive().optional(),
        apgar: z.array(z.int().min(0).max(10)).optional(),
      }),
    )
    .optional(),
  complications: z.string().trim().min(1).optional(),
  comment: z.string().trim().min(1).optional(),
})
