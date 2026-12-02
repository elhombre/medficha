import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import type { Hono, MiddlewareHandler } from 'hono'
import { z } from 'zod'
import type { Database, Transaction } from '../db/database.js'
import {
  type DiagnosisDefinition,
  diagnosisDefinitionSchema,
  eventTypeDefinitionSchema,
  isSchoolLessonEventType,
  type ReferenceCatalog,
  type ReferenceDefinition,
  referenceCatalogs,
  referenceCode,
  referenceLabelsSchema,
  referenceSpecialtySchema,
} from '../db/references-data.js'
import { referenceEntry } from '../db/schema.js'
import { type AppEnv, parseInput, parseUuid, readJsonBody } from '../http.js'
import { badRequest, conflict, notFound } from '../http-error.js'
import { createRouteRegistrar, type OpenApiBuilder, uuidParam } from '../openapi.js'
import { obgynDiagnoses } from '../specialties/obgyn/schema.js'
import { requireRegistryAdmin } from '../workspaces/registry-access.js'
import { specialties } from '../workspaces/workspace-input.js'

const referenceListQuery = z.object({
  catalog: z.enum(referenceCatalogs).optional(),
  specialty: z.enum(specialties).optional(),
})

const sortOrderSchema = z.int().min(-32768).max(32767)
const anyDefinitionSchema = z.union([diagnosisDefinitionSchema, eventTypeDefinitionSchema]).nullable()

export const referenceEntryResponse = z.object({
  id: z.uuid(),
  catalog: z.enum(referenceCatalogs),
  specialty: referenceSpecialtySchema,
  code: z.string(),
  labels: referenceLabelsSchema,
  definition: anyDefinitionSchema,
  sortOrder: z.int(),
  isSystem: z.boolean(),
  archived: z.boolean(),
})

const createBase = {
  specialty: referenceSpecialtySchema.optional(),
  code: referenceCode,
  labels: referenceLabelsSchema,
  sortOrder: sortOrderSchema.default(0),
}

export const referenceCreateInput = z.discriminatedUnion('catalog', [
  z.strictObject({
    ...createBase,
    catalog: z.literal('diagnosis'),
    definition: diagnosisDefinitionSchema.default({ param: 'none' }),
  }),
  z.strictObject({
    ...createBase,
    catalog: z.literal('event_type'),
    definition: eventTypeDefinitionSchema.nullable().optional(),
  }),
  z.strictObject({
    ...createBase,
    catalog: z.literal('delivery_facility'),
    definition: z.null().optional(),
  }),
  z.strictObject({
    ...createBase,
    catalog: z.literal('specialist'),
    definition: z.null().optional(),
  }),
])

export const referenceUpdateInput = z.strictObject({
  specialty: referenceSpecialtySchema.optional(),
  labels: referenceLabelsSchema.optional(),
  definition: anyDefinitionSchema.optional(),
  sortOrder: sortOrderSchema.optional(),
  archived: z.boolean().optional(),
})

function validateDefinitionForCatalog(catalog: ReferenceCatalog, definition: unknown): ReferenceDefinition {
  if (catalog === 'diagnosis') {
    const parsed = diagnosisDefinitionSchema.safeParse(definition ?? { param: 'none' })
    if (!parsed.success) throw badRequest('Check the diagnosis definition fields.')
    return parsed.data
  }
  if (catalog === 'event_type') {
    if (definition === null || definition === undefined) return null
    const parsed = eventTypeDefinitionSchema.safeParse(definition)
    if (!parsed.success) throw badRequest('Check the event type definition fields.')
    return parsed.data
  }
  if (definition !== null && definition !== undefined) {
    throw badRequest('This catalog does not accept a definition.')
  }
  return null
}

function codeConflict(error?: unknown): never {
  if (error !== undefined) {
    const cause = (error as { cause?: { code?: string; constraint?: string } }).cause
    if (cause?.code !== '23505' || cause.constraint !== 'reference_entry_catalog_code_key') throw error
  }
  throw conflict({
    statusCode: 409,
    code: 'reference_code_conflict',
    message: 'A reference entry with this code already exists in this catalog.',
  })
}

async function requireCompatibleDiagnosisDefinition(
  tx: Transaction,
  code: string,
  previous: DiagnosisDefinition | undefined,
  next: DiagnosisDefinition,
) {
  if (!previous || previous.param === 'none') return
  const formatChanged = next.param !== previous.param
  let removedParameter: ReturnType<typeof sql> | undefined
  if (previous.param === 'enum') {
    const nextOptions = new Set(next.options?.map(option => option.value))
    const removed = previous.options?.filter(option => formatChanged || !nextOptions.has(option.value))
    if (removed?.length)
      removedParameter = inArray(
        sql`item->>'value'`,
        removed.map(option => option.value),
      )
  } else if (formatChanged) {
    const field = previous.param === 'ratio' ? 'denominator' : 'text'
    removedParameter = sql`item->>${field} is not null`
  }
  if (!removedParameter) return

  const [used] = await tx
    .select({ found: sql`1` })
    .from(obgynDiagnoses)
    .where(sql`exists (
      select 1 from jsonb_array_elements(${obgynDiagnoses.diagnoses}) as item
      where item->>'code' = ${code} and ${removedParameter}
    )`)
    .limit(1)
  if (!used) return
  if (formatChanged) {
    throw badRequest({
      code: 'diagnosis_parameter_format_in_use',
      message: 'Saved diagnoses use this parameter format. Create a new entry for the new format.',
    })
  }
  throw badRequest({
    code: 'diagnosis_parameter_option_in_use',
    message: 'Saved diagnoses use an option you removed. Restore the option or create a new entry.',
  })
}

export function registerReferencesRoutes(
  app: Hono<AppEnv>,
  openapi: OpenApiBuilder,
  sessionMiddleware: MiddlewareHandler<AppEnv>,
  getDb: () => Database,
) {
  const route = createRouteRegistrar(app, openapi, sessionMiddleware, {
    basePath: '/api/references',
    tags: ['References'],
    defaultResponses: {
      403: { description: 'The registry administrator permission is required.' },
    },
  })

  route(
    {
      method: 'get',
      path: '/',
      query: referenceListQuery,
      responses: {
        200: { schema: z.array(referenceEntryResponse) },
        400: { description: 'Invalid reference filter parameters.' },
      },
    },
    async c => {
      const { catalog, specialty } = parseInput(referenceListQuery, c.req.query())
      const conditions = [
        catalog ? eq(referenceEntry.catalog, catalog) : undefined,
        specialty ? or(eq(referenceEntry.specialty, specialty), isNull(referenceEntry.specialty)) : undefined,
      ]
      const rows = await getDb()
        .select()
        .from(referenceEntry)
        .where(and(...conditions))
        .orderBy(
          asc(referenceEntry.catalog),
          asc(referenceEntry.sortOrder),
          asc(referenceEntry.code),
          asc(referenceEntry.id),
        )
      return c.json(rows)
    },
  )

  route(
    {
      method: 'post',
      path: '/',
      body: referenceCreateInput,
      responses: {
        201: { schema: referenceEntryResponse },
        400: { description: 'The reference entry fields are invalid.' },
        409: { description: 'A reference entry with this code already exists in this catalog.' },
      },
    },
    async c => {
      const input = parseInput(referenceCreateInput, await readJsonBody(c))
      if (input.catalog === 'diagnosis' && input.code === 'other') {
        throw badRequest({
          statusCode: 400,
          code: 'reserved_reference_code',
          message: 'The code "other" is reserved for free-text diagnoses.',
        })
      }
      const definition = validateDefinitionForCatalog(input.catalog, input.definition)
      const specialty =
        input.specialty !== undefined
          ? input.specialty
          : input.catalog === 'diagnosis' || input.catalog === 'event_type'
            ? 'obgyn'
            : null
      const created = await getDb().transaction(async tx => {
        await requireRegistryAdmin(tx, c.get('actor'))
        const [row] = await tx
          .insert(referenceEntry)
          .values({
            catalog: input.catalog,
            specialty,
            code: input.code,
            labels: input.labels,
            definition,
            sortOrder: input.sortOrder,
            isSystem: false,
            archived: false,
          })
          .onConflictDoNothing({ target: [referenceEntry.catalog, referenceEntry.code] })
          .returning()
        return row ?? codeConflict()
      })
      return c.json(created, 201)
    },
  )

  route(
    {
      method: 'patch',
      path: '/:id',
      params: [uuidParam('id')],
      body: referenceUpdateInput,
      responses: {
        200: { schema: referenceEntryResponse },
        400: { description: 'The reference entry fields are invalid or protected.' },
        404: { description: 'This reference entry is unavailable.' },
      },
    },
    async c => {
      const id = parseUuid(c.req.param('id'), 'id')
      const input = parseInput(referenceUpdateInput, await readJsonBody(c))
      const updated = await getDb().transaction(async tx => {
        await requireRegistryAdmin(tx, c.get('actor'))
        const [existing] = await tx.select().from(referenceEntry).where(eq(referenceEntry.id, id)).for('update')
        if (!existing) throw notFound('This reference entry is unavailable.')
        if (existing.isSystem && input.archived === true) {
          throw badRequest({
            statusCode: 400,
            code: 'system_reference_protected',
            message: 'System reference entries cannot be archived.',
          })
        }
        let nextDefinition = existing.definition
        if (input.definition !== undefined) {
          nextDefinition = validateDefinitionForCatalog(existing.catalog, input.definition)
          if (existing.catalog === 'event_type' && isSchoolLessonEventType(existing.code)) {
            nextDefinition = { ...(nextDefinition ?? {}), caseTypes: ['pregnancy'] }
          }
          if (nextDefinition && 'param' in nextDefinition) {
            const previous = existing.definition
            await requireCompatibleDiagnosisDefinition(
              tx,
              existing.code,
              previous && 'param' in previous ? previous : undefined,
              nextDefinition,
            )
          }
        }
        const [row] = await tx
          .update(referenceEntry)
          .set({
            specialty: input.specialty === undefined ? existing.specialty : input.specialty,
            labels: input.labels ?? existing.labels,
            definition: nextDefinition,
            sortOrder: input.sortOrder ?? existing.sortOrder,
            archived: input.archived ?? existing.archived,
          })
          .where(eq(referenceEntry.id, id))
          .returning()
        return row
      })
      return c.json(updated)
    },
  )
}
