import { and, asc, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import type { Hono, MiddlewareHandler } from 'hono'
import { z } from 'zod'
import { referenceFindingKinds } from '../db/clinical-data.js'
import type { Database, Transaction } from '../db/database.js'
import {
  type DiagnosisDefinition,
  diagnosisDefinitionSchema,
  eventTypeDefinitionSchema,
  type ReferenceCatalog,
  type ReferenceDefinition,
  referenceCatalogs,
  referenceCode,
  referenceLabelsSchema,
  referenceSpecialtySchema,
} from '../db/references-data.js'
import { caseFinding, caseFindingDetail, referenceEntry, referenceEntrySpecialty } from '../db/schema.js'
import { type AppEnv, parseInput, parseUuid, readJsonBody } from '../http.js'
import { badRequest, conflict, notFound } from '../http-error.js'
import { createRouteRegistrar, type OpenApiBuilder, uuidParam } from '../openapi.js'
import { requireWorkspace } from '../patients/patient-access.js'
import { specialtyProfiles } from '../specialties/profiles.js'
import { requireRegistryAdmin } from '../workspaces/registry-access.js'
import { specialties } from '../workspaces/workspace-input.js'
import { referenceScope, type Specialty, splitReferenceDefinition, withReferenceOptions } from './reference-scope.js'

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
  specialties: z.array(z.enum(specialties)),
  findingKind: z.enum(referenceFindingKinds).nullable(),
  code: z.string(),
  labels: referenceLabelsSchema,
  definition: anyDefinitionSchema,
  sortOrder: z.int(),
  isSystem: z.boolean(),
  archived: z.boolean(),
})

const createBase = {
  specialty: referenceSpecialtySchema.optional(),
  specialties: z.array(z.enum(specialties)).optional(),
  code: referenceCode,
  labels: referenceLabelsSchema,
  sortOrder: sortOrderSchema.default(0),
}

export const referenceCreateInput = z.discriminatedUnion('catalog', [
  z.strictObject({
    ...createBase,
    catalog: z.literal('diagnosis'),
    definition: diagnosisDefinitionSchema.default({ param: 'none' }),
    findingKind: z.enum(referenceFindingKinds).default('diagnosis'),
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
  specialties: z.array(z.enum(specialties)).optional(),
  findingKind: z.enum(referenceFindingKinds).optional(),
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
        caseFindingDetail.value,
        removed.map(option => option.value),
      )
    if (formatChanged && next.param !== 'text') {
      const textUsed = isNotNull(caseFindingDetail.text)
      removedParameter = removedParameter ? sql`(${removedParameter} or ${textUsed})` : textUsed
    }
  } else if (formatChanged) {
    removedParameter = isNotNull(previous.param === 'ratio' ? caseFindingDetail.denominator : caseFindingDetail.text)
  }
  if (!removedParameter) return

  const [used] = await tx
    .select({ found: sql`1` })
    .from(caseFinding)
    .innerJoin(caseFindingDetail, eq(caseFinding.id, caseFindingDetail.findingId))
    .where(and(eq(caseFinding.code, code), removedParameter))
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

async function readReferenceCatalog(db: Database | Transaction, specialty?: Specialty, catalog?: ReferenceCatalog) {
  const rows = await db
    .select({
      entry: referenceEntry,
      membership: { specialty: referenceEntrySpecialty.specialty, options: referenceEntrySpecialty.options },
    })
    .from(referenceEntry)
    .leftJoin(referenceEntrySpecialty, eq(referenceEntry.id, referenceEntrySpecialty.referenceId))
    .where(
      and(catalog ? eq(referenceEntry.catalog, catalog) : undefined, specialty ? referenceScope(specialty) : undefined),
    )
    .orderBy(
      asc(referenceEntry.catalog),
      asc(referenceEntry.sortOrder),
      asc(referenceEntry.code),
      asc(referenceEntrySpecialty.specialty),
    )

  const byId = new Map<string, typeof referenceEntry.$inferSelect & { specialties: Specialty[] }>()
  for (const { entry, membership } of rows) {
    const view = byId.get(entry.id) ?? { ...entry, specialties: [] }
    if (membership) {
      view.specialties.push(membership.specialty)
      if (!specialty || specialty === membership.specialty) {
        view.definition = withReferenceOptions(view.definition, membership.options)
      }
    }
    byId.set(entry.id, view)
  }
  return [...byId.values()]
}

async function writeReferenceMemberships(
  tx: Transaction,
  id: string,
  selected: Specialty[],
  options: (typeof referenceEntrySpecialty.$inferSelect)['options'],
) {
  await tx.delete(referenceEntrySpecialty).where(eq(referenceEntrySpecialty.referenceId, id))
  if (selected.length) {
    await tx.insert(referenceEntrySpecialty).values(
      selected.map(specialty => ({
        referenceId: id,
        specialty,
        options: specialtyProfiles[specialty].referenceOptions(options),
      })),
    )
  }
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
  const workspaceRoute = createRouteRegistrar(app, openapi, sessionMiddleware, {
    basePath: '/api/workspaces/:workspaceId/references',
    tags: ['References'],
    defaultParams: [uuidParam('workspaceId')],
    defaultResponses: {
      403: { description: 'The workspace is unavailable.' },
    },
  })
  workspaceRoute(
    { method: 'get', path: '/', responses: { 200: { schema: z.array(referenceEntryResponse) } } },
    async c => {
      const workspaceId = parseUuid(c.req.param('workspaceId'), 'workspaceId')
      const workspace = await requireWorkspace(getDb(), c.get('actor'), workspaceId)
      return c.json(await readReferenceCatalog(getDb(), workspace.specialty))
    },
  )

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
      return c.json(await readReferenceCatalog(getDb(), specialty, catalog))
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
      const selected = [...new Set(input.specialties ?? (specialty ? [specialty] : []))]
      const { base, options } = splitReferenceDefinition(definition)
      const created = await getDb().transaction(async tx => {
        await requireRegistryAdmin(tx, c.get('actor'))
        const [row] = await tx
          .insert(referenceEntry)
          .values({
            catalog: input.catalog,
            specialty: selected[0] ?? null,
            code: input.code,
            labels: input.labels,
            definition: base,
            findingKind: input.catalog === 'diagnosis' ? input.findingKind : null,
            sortOrder: input.sortOrder,
            isSystem: false,
            archived: false,
          })
          .onConflictDoNothing({ target: [referenceEntry.catalog, referenceEntry.code] })
          .returning()
        if (!row) return codeConflict()
        await writeReferenceMemberships(tx, row.id, selected, options)
        return { ...row, definition, specialties: selected }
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
        const memberships = await tx
          .select()
          .from(referenceEntrySpecialty)
          .where(eq(referenceEntrySpecialty.referenceId, id))
        const selected = [
          ...new Set(
            input.specialties ??
              (input.specialty === undefined
                ? memberships.map(link => link.specialty)
                : input.specialty
                  ? [input.specialty]
                  : []),
          ),
        ]
        if (input.definition !== undefined) {
          nextDefinition = validateDefinitionForCatalog(existing.catalog, input.definition)
          if (existing.catalog === 'event_type') {
            for (const specialty of selected) {
              nextDefinition = specialtyProfiles[specialty].eventDefinition(existing.code, nextDefinition)
            }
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
        const { base, options } = splitReferenceDefinition(nextDefinition)
        const definitionOptions =
          input.definition === undefined ? (memberships.find(link => link.options)?.options ?? null) : options
        const [row] = await tx
          .update(referenceEntry)
          .set({
            specialty: selected[0] ?? null,
            labels: input.labels ?? existing.labels,
            definition: base,
            findingKind: existing.catalog === 'diagnosis' ? (input.findingKind ?? existing.findingKind) : null,
            sortOrder: input.sortOrder ?? existing.sortOrder,
            archived: input.archived ?? existing.archived,
          })
          .where(eq(referenceEntry.id, id))
          .returning()
        await writeReferenceMemberships(tx, row.id, selected, definitionOptions)
        return { ...row, specialties: selected, definition: withReferenceOptions(base, definitionOptions) }
      })
      return c.json(updated)
    },
  )
}
