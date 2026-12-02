import { z } from 'zod'
import { clinicalFindingKinds } from '../db/clinical-data.js'
import { diagnosisDefinitionSchema, referenceLabelsSchema } from '../db/references-data.js'

export const diagnosisItem = z.strictObject({
  code: z.string().trim().min(1).max(100),
  value: z.string().trim().min(1).max(200).optional(),
  denominator: z.int().positive().optional(),
  text: z.string().regex(/\S/u).max(32_000).optional(),
  fetusNumber: z.int().min(1).max(2_147_483_647).optional(),
})

export const diagnoses = z.array(diagnosisItem).max(100)
export const clinicalFindings = z
  .array(
    diagnosisItem.extend({
      kind: z.enum(clinicalFindingKinds),
      reference: z
        .object({ labels: referenceLabelsSchema, definition: diagnosisDefinitionSchema.nullable() })
        .optional(),
    }),
  )
  .max(100)
export type DiagnosisItem = z.infer<typeof diagnosisItem>
export function diagnosisKey({ code, fetusNumber }: DiagnosisItem) {
  return JSON.stringify([code, fetusNumber ?? null])
}
export type ClinicalFinding = z.infer<typeof clinicalFindings>[number]
