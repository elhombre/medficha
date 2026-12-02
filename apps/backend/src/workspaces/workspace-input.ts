import { z } from 'zod'

export const specialties = ['obgyn'] as const
export const caseTypes = ['general', 'pregnancy'] as const

export const workspaceInput = z.strictObject({
  name: z.string().trim().min(1).max(200),
  clinicId: z.uuid().nullable().default(null),
  specialty: z.enum(specialties),
  defaultCaseType: z.enum(caseTypes),
  minimumPatientAge: z.int().min(0).max(2_147_483_647).default(0),
})
