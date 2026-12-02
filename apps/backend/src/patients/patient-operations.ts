import { and, asc, desc, eq, getTableColumns, inArray, isNotNull, isNull, ne, type SQL, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Database } from '../db/database.js'
import { caseEvent, patientCard, person, workspace } from '../db/schema.js'
import { badRequest, forbidden, notFound } from '../http-error.js'
import { specialtyProfiles } from '../specialties/profiles.js'
import type { Actor } from '../workspaces/workspace-operations.js'
import { eventNeedsOutcome } from './clinical-events.js'
import { readClinicalFindings } from './clinical-findings.js'
import { readNotes } from './note-operations.js'
import { requireWorkspace } from './patient-access.js'
import {
  type DeletedPatients,
  directions,
  type PatientDetail,
  type PatientList,
  type PatientListQuery,
  sortFields,
} from './patient-contract.js'
import { ageOn } from './patient-display.js'
import { patientSearchSql } from './patient-search-sql.js'
import { readPersonClinical } from './person-clinical.js'

const identityFields = {
  id: patientCard.id,
  lastName: person.lastName,
  firstName: person.firstName,
  patronymic: person.patronymic,
  birthDate: person.birthDate,
  localRecordNumber: patientCard.localRecordNumber,
}

const patientFields = {
  ...identityFields,
  surnameHistory: person.surnameHistory,
  phone: person.contactPhone,
  tags: patientCard.tags,
}

type SortField = (typeof sortFields)[number]
type Direction = (typeof directions)[number]

const cursorSchema = z.strictObject({
  v: z.literal(1),
  sort: z.enum(sortFields),
  direction: z.enum(directions),
  profileFilter: z.string().optional(),
  asOf: z.iso.date(),
  key: z.union([z.string(), z.number()]).nullable(),
  lastName: z.string().nullable(),
  firstName: z.string().nullable(),
  patronymic: z.string().nullable(),
  id: z.uuid(),
})
type PatientCursor = z.infer<typeof cursorSchema>

function encodeCursor(cursor: PatientCursor) {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url')
}

function decodeCursor(
  raw: string,
  sort: SortField,
  direction: Direction,
  profileFilter: string | undefined,
  cast?: 'date' | 'int',
): PatientCursor {
  let json: unknown
  try {
    json = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'))
  } catch {
    throw badRequest('Invalid cursor.')
  }
  const parsed = cursorSchema.safeParse(json)
  if (
    !parsed.success ||
    parsed.data.sort !== sort ||
    parsed.data.direction !== direction ||
    parsed.data.profileFilter !== profileFilter ||
    (cast === 'date' && !z.iso.date().nullable().safeParse(parsed.data.key).success) ||
    (cast === 'int' && !z.int().nullable().safeParse(parsed.data.key).success)
  ) {
    throw badRequest('Invalid cursor.')
  }
  return parsed.data
}

type KeysetTerm = {
  expr: SQL
  direction: Direction
  value: string | number | null
  cast: 'text' | 'date' | 'int'
}

function afterCursorSql(keys: KeysetTerm[], idExpr: SQL, cursorId: string): SQL {
  if (!keys.length) return sql`${idExpr} > ${cursorId}::uuid`
  const [head, ...tail] = keys
  const rest = afterCursorSql(tail, idExpr, cursorId)
  if (head.value === null) {
    return sql`(${head.expr} is null and ${rest})`
  }
  const bound =
    head.cast === 'date'
      ? sql`${head.value}::date`
      : head.cast === 'int'
        ? sql`${head.value}::int`
        : sql`${head.value}::text collate "ru-x-icu"`
  const op = head.direction === 'asc' ? sql`>` : sql`<`
  return sql`((${head.expr} is null or ${head.expr} ${op} ${bound}) or (${head.expr} = ${bound} and ${rest}))`
}

const { caseId, uniqueKey, ...eventFields } = getTableColumns(caseEvent)
const readOnly = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const

type SqlPatientRow = {
  id: string
  last_name: string | null
  first_name: string | null
  patronymic: string | null
  birth_date: string | null
  local_record_number: string | null
  sort_key: string | number | null
}

export function listPatients(
  db: Database,
  actor: Actor,
  workspaceId: string,
  query: PatientListQuery,
  asOf: string,
): Promise<PatientList> {
  return db.transaction(async tx => {
    const ws = await requireWorkspace(tx, actor, workspaceId)
    const profile = specialtyProfiles[ws.specialty]
    const { cohort, direction, filter, filterKey } = profile.listCriteria(ws.defaultCaseType, query)
    const { sort } = query
    const primarySort = sort === 'birth' ? { expr: sql`m.birth_date`, cast: 'date' as const } : profile.listSort(sort)
    const cursor = query.cursor ? decodeCursor(query.cursor, sort, direction, filterKey, primarySort?.cast) : null
    const effectiveAsOf = cursor?.asOf ?? asOf

    const totalResult = await tx.execute<{ total: number }>(sql`
      select count(*)::int as total
      from patient_card
      where workspace_id = ${workspaceId}::uuid and deleted_at is null
    `)
    const totalCards = totalResult.rows[0]?.total ?? 0

    const searchFilter = patientSearchSql(query.search) ?? sql`true`
    const joinKind = cohort === 'all' ? sql.raw('left join') : sql.raw('inner join')
    const matchedCte = sql`
      with rep as (${profile.representativeCases(workspaceId, cohort, effectiveAsOf, ws.defaultCaseType)}),
      matched as (
        select card.id, per.last_name, per.first_name, per.patronymic, per.birth_date, card.local_record_number, rep.*
        from patient_card card
        inner join person per on per.id = card.person_id
        ${joinKind} rep on rep.card_id = card.id
        where card.workspace_id = ${workspaceId}::uuid
          and card.deleted_at is null
          and ${searchFilter}
          ${filter ? sql`and ${filter}` : sql``}
      )
    `

    const matchedCountResult = await tx.execute<{ total: number }>(sql`
      ${matchedCte}
      select count(*)::int as total from matched
    `)
    const matchedCards = matchedCountResult.rows[0]?.total ?? 0

    const dirSql = direction === 'asc' ? sql.raw('asc') : sql.raw('desc')
    const nameDir: Direction = sort === 'name' ? direction : 'asc'
    const nameDirSql = nameDir === 'asc' ? sql.raw('asc') : sql.raw('desc')
    const nameSorts = {
      lastName: sql`m.last_name collate "ru-x-icu"`,
      firstName: sql`m.first_name collate "ru-x-icu"`,
      patronymic: sql`m.patronymic collate "ru-x-icu"`,
    }
    const orderBy = sql`
      ${primarySort ? sql`${primarySort.expr} ${dirSql} nulls last,` : sql``}
      ${nameSorts.lastName} ${nameDirSql} nulls last,
      ${nameSorts.firstName} ${nameDirSql} nulls last,
      ${nameSorts.patronymic} ${nameDirSql} nulls last,
      m.id asc
    `

    let cursorFilter = sql`true`
    if (cursor) {
      const keys: KeysetTerm[] = [
        { expr: nameSorts.lastName, direction: nameDir, value: cursor.lastName, cast: 'text' },
        { expr: nameSorts.firstName, direction: nameDir, value: cursor.firstName, cast: 'text' },
        { expr: nameSorts.patronymic, direction: nameDir, value: cursor.patronymic, cast: 'text' },
      ]
      if (primarySort) {
        keys.unshift({ expr: primarySort.expr, cast: primarySort.cast, direction, value: cursor.key })
      }
      cursorFilter = afterCursorSql(keys, sql`m.id`, cursor.id)
    }

    const pageResult = await tx.execute<SqlPatientRow & Parameters<typeof profile.listObservation>[0]>(sql`
      ${matchedCte}
      select
        m.id,
        m.last_name,
        m.first_name,
        m.patronymic,
        to_char(m.birth_date, 'YYYY-MM-DD') as birth_date,
        m.local_record_number,
        ${profile.listColumns},
        ${primarySort?.cast === 'date' ? sql`to_char(${primarySort.expr}, 'YYYY-MM-DD')` : (primarySort?.expr ?? sql`null`)} as sort_key
      from matched m
      where ${cursorFilter}
      order by ${orderBy}
      limit ${query.limit + 1}
    `)

    const hasMore = pageResult.rows.length > query.limit
    const pageRows = hasMore ? pageResult.rows.slice(0, query.limit) : pageResult.rows

    const rows: PatientList['rows'] = pageRows.map(row => {
      const { display, date } = profile.listObservation(row, effectiveAsOf)
      return {
        id: row.id,
        lastName: row.last_name,
        firstName: row.first_name,
        patronymic: row.patronymic,
        birthDate: row.birth_date,
        localRecordNumber: row.local_record_number,
        age: ageOn(row.birth_date, date),
        observation: display,
      }
    })

    let nextCursor: string | null = null
    if (hasMore && pageRows.length) {
      const last = pageRows[pageRows.length - 1]
      nextCursor = encodeCursor({
        v: 1,
        sort,
        direction,
        profileFilter: filterKey,
        asOf: effectiveAsOf,
        key: last.sort_key,
        lastName: last.last_name,
        firstName: last.first_name,
        patronymic: last.patronymic,
        id: last.id,
      })
    }

    return { asOf: effectiveAsOf, totalCards, matchedCards, rows, nextCursor }
  }, readOnly)
}

export function listDeletedPatients(db: Database, actor: Actor, workspaceId: string): Promise<DeletedPatients> {
  return db.transaction(async tx => {
    if (actor.role !== 'doctor') throw forbidden('Only the owner can see deleted cards.')
    await requireWorkspace(tx, actor, workspaceId)
    const rows = await tx
      .select({ ...identityFields, deletedAt: patientCard.deletedAt })
      .from(patientCard)
      .innerJoin(person, eq(patientCard.personId, person.id))
      .where(and(eq(patientCard.workspaceId, workspaceId), isNotNull(patientCard.deletedAt)))
      .orderBy(desc(patientCard.deletedAt), asc(patientCard.id))
    return rows.flatMap(({ deletedAt, ...card }) =>
      deletedAt ? [{ ...card, deletedAt: deletedAt.toISOString() }] : [],
    )
  }, readOnly)
}

export function readPatient(
  db: Database,
  actor: Actor,
  workspaceId: string,
  cardId: string,
  asOf: string,
): Promise<PatientDetail> {
  return db.transaction(async tx => {
    const workspaceAccess = await requireWorkspace(tx, actor, workspaceId)
    const profile = specialtyProfiles[workspaceAccess.specialty]
    const [patient] = await tx
      .select({
        ...patientFields,
        personId: person.id,
        customFields: patientCard.customFields,
      })
      .from(patientCard)
      .innerJoin(person, eq(patientCard.personId, person.id))
      .where(and(eq(patientCard.workspaceId, workspaceId), eq(patientCard.id, cardId), isNull(patientCard.deletedAt)))
    if (!patient) throw notFound('This patient card is unavailable in the workspace.')

    const clinical = await readPersonClinical(tx, patient.personId)
    const observations = await profile.readObservations(tx, cardId, asOf)
    const caseIds = observations.map(({ display }) => display.id)
    const findingsByCase = await readClinicalFindings(tx, caseIds)
    const events = caseIds.length
      ? await tx
          .select({ caseId, event: eventFields })
          .from(caseEvent)
          .where(inArray(caseId, caseIds))
          .orderBy(sql`${profile.eventOrder} desc nulls last`, asc(caseEvent.id))
      : []

    const current: PatientDetail['current'] = []
    const history: PatientDetail['history'] = []
    const eventsByCase = new Map<string, (typeof events)[number]['event'][]>()
    for (const { caseId, event } of events) {
      const group = eventsByCase.get(caseId)
      if (group) group.push(event)
      else eventsByCase.set(caseId, [event])
    }
    for (const { display, current: isCurrent, date } of observations) {
      const rawEvents = eventsByCase.get(display.id) ?? []
      const group = isCurrent && display.caseType === workspaceAccess.defaultCaseType ? current : history
      group.push({
        ...display,
        age: ageOn(patient.birthDate, date),
        diagnoses: findingsByCase.get(display.id) ?? [],
        events: rawEvents.map(event => ({
          ...event,
          needsOutcome: eventNeedsOutcome(event, asOf) && !profile.eventTargetCovered(event, rawEvents, display),
        })),
      })
    }
    const notes = await readNotes(tx, actor, cardId)
    const linkedCards =
      actor.role === 'doctor'
        ? await tx
            .select({ cardId: patientCard.id, workspaceId: workspace.id, workspaceName: workspace.name })
            .from(patientCard)
            .innerJoin(workspace, eq(patientCard.workspaceId, workspace.id))
            .where(
              and(
                eq(patientCard.personId, patient.personId),
                eq(workspace.ownerId, actor.id),
                ne(workspace.id, workspaceId),
                isNull(patientCard.deletedAt),
              ),
            )
            .orderBy(workspace.name, workspace.id)
        : []
    return { ...patient, clinical, asOf, notes, linkedCards, age: ageOn(patient.birthDate, asOf), current, history }
  }, readOnly)
}
