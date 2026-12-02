import { z } from 'zod'

export const pregnancyStatuses = ['active', 'delivered', 'transferred', 'dropped', 'terminated'] as const
export const twinTypes = ['dcda', 'mcda', 'mcma'] as const
export const obgynFetusFindingCodes = ['amniotic_fluid', 'marginal_cord_insertion'] as const
export const pregnancyCount = z.int().min(1).max(2_147_483_647)

export const gestationalAge = z.strictObject({
  weeks: z.int().min(0).max(45),
  days: z.int().min(0).max(6),
})

export const referenceGestation = gestationalAge.extend({
  date: z.iso.date().optional(),
  sourceNote: z.string().trim().min(1).optional(),
})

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
