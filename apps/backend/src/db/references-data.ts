import { z } from 'zod'
import { caseTypes, specialties } from '../workspaces/workspace-input.js'

export const referenceCatalogs = ['diagnosis', 'event_type', 'delivery_facility', 'specialist'] as const
export type ReferenceCatalog = (typeof referenceCatalogs)[number]

export const diagnosisParamTypes = ['none', 'enum', 'ratio', 'text'] as const
export type DiagnosisParamType = (typeof diagnosisParamTypes)[number]

const labelText = z.string().trim().min(1).max(200)
export const referenceCode = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[a-z0-9][a-z0-9_-]*$/u)

export const referenceLabelsSchema = z.strictObject({
  en: labelText,
  ru: labelText,
})
export type ReferenceLabels = z.infer<typeof referenceLabelsSchema>

export const diagnosisOptionSchema = z.strictObject({
  value: z.string().trim().min(1).max(100),
  labels: referenceLabelsSchema,
})

export const diagnosisDefinitionSchema = z
  .strictObject({
    param: z.enum(diagnosisParamTypes),
    paramLabel: referenceLabelsSchema.optional(),
    options: z.array(diagnosisOptionSchema).max(100).optional(),
    suggestHighRisk: z.boolean().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.param === 'none' && value.paramLabel) {
      ctx.addIssue({
        code: 'custom',
        path: ['paramLabel'],
        message: 'Only parameterized diagnoses accept a parameter label.',
      })
    }
    if (value.param === 'enum') {
      if (!value.options?.length) {
        ctx.addIssue({ code: 'custom', path: ['options'], message: 'Enum diagnoses require at least one option.' })
        return
      }
      const unique = new Set(value.options.map(option => option.value))
      if (unique.size !== value.options.length) {
        ctx.addIssue({ code: 'custom', path: ['options'], message: 'Diagnosis options must have unique values.' })
      }
    } else if (value.options?.length) {
      ctx.addIssue({ code: 'custom', path: ['options'], message: 'Only enum diagnoses accept options.' })
    }
  })

export const eventTypeDefinitionSchema = z.strictObject({
  programWeeks: z.string().trim().min(1).max(50).optional(),
  caseTypes: z
    .array(z.enum(caseTypes))
    .min(1)
    .max(caseTypes.length)
    .refine(types => new Set(types).size === types.length)
    .optional(),
})

export type DiagnosisDefinition = z.infer<typeof diagnosisDefinitionSchema>
export type EventTypeDefinition = z.infer<typeof eventTypeDefinitionSchema>
export type ReferenceDefinition = DiagnosisDefinition | EventTypeDefinition | null

export const referenceSpecialtySchema = z.enum(specialties).nullable()

export type ReferenceSeedDefinition = {
  code: string
  labels: ReferenceLabels
  sortOrder: number
  isSystem: boolean
} & (
  | { catalog: 'diagnosis'; definition: DiagnosisDefinition }
  | { catalog: 'event_type'; definition: EventTypeDefinition | null }
  | { catalog: 'delivery_facility' | 'specialist'; definition: null }
)
