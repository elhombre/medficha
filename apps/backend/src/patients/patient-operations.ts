import { and, asc, desc, eq, getTableColumns, inArray, isNotNull, isNull, ne, type SQL, sql } from 'drizzle-orm'
import { calculateGestationAt } from 'medlib/pregnancy-timeline'
import { z } from 'zod'
import type { Database } from '../db/database.js'
import { caseEvent, patientCard, patientCase, person, workspace } from '../db/schema.js'
import { badRequest, forbidden, notFound } from '../http-error.js'
import { delivery, obgynCard, obgynDiagnoses, pregnancyCase } from '../specialties/obgyn/schema.js'
import type { Actor } from '../workspaces/workspace-operations.js'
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
import {
  ageOn,
  displayObservation,
  isCurrent,
  latestFirst,
  type ObservationInput,
  observationDate,
} from './patient-display.js'
import { patientSearchSql } from './patient-search-sql.js'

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

const observationFields = {
  id: patientCase.id,
  caseType: patientCase.caseType,
  generalStatus: patientCase.generalStatus,
  reason: patientCase.reason,
  tags: patientCase.tags,
  createdAt: patientCase.createdAt,
}

const pregnancyFields = {
  status: pregnancyCase.status,
  highRisk: pregnancyCase.highRisk,
  regDate: pregnancyCase.regDate,
  outcomeDate: pregnancyCase.outcomeDate,
  calculatedLmpDate: pregnancyCase.calculatedLmpDate,
  leaveStart: pregnancyCase.leaveStart,
  leaveEnd: pregnancyCase.leaveEnd,
  edd: pregnancyCase.edd,
}

type ObservationRow = Pick<typeof patientCase.$inferSelect, keyof typeof observationFields>
type PregnancyRow = Pick<typeof pregnancyCase.$inferSelect, keyof typeof pregnancyFields>
type SortField = (typeof sortFields)[number]
type Direction = (typeof directions)[number]
type Cohort = NonNullable<PatientListQuery['cohort']>

const cursorSchema = z.strictObject({
  v: z.literal(1),
  sort: z.enum(sortFields),
  direction: z.enum(directions),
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

function decodeCursor(raw: string, sort: SortField, direction: Direction): PatientCursor {
  let json: unknown
  try {
    json = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'))
  } catch {
    throw badRequest('Invalid cursor.')
  }
  const parsed = cursorSchema.safeParse(json)
  if (!parsed.success || parsed.data.sort !== sort || parsed.data.direction !== direction) {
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

function observationInput(
  { id, reason, caseType, generalStatus, createdAt }: ObservationRow,
  pregnancy: PregnancyRow | null,
  deliveryDate: string | null,
): ObservationInput {
  if (caseType === 'general' && generalStatus)
    return { id, reason, caseType, status: generalStatus, createdAt: createdAt.toISOString() }
  if (caseType === 'pregnancy' && pregnancy) {
    const outcomeDate =
      pregnancy.status === 'delivered' ? (deliveryDate ?? pregnancy.outcomeDate) : pregnancy.outcomeDate
    return {
      id,
      reason,
      caseType,
      ...pregnancy,
      createdAt: createdAt.toISOString(),
      outcomeDate: pregnancy.status === 'active' ? null : outcomeDate,
    }
  }
  throw new Error('The observation does not have valid data for its type.')
}

function deliveryDetails(outcome: typeof delivery.$inferSelect | null, fallbackDate: string | null) {
  if (!outcome) return fallbackDate ? { date: fallbackDate } : null
  const { date, gestationWeeks, gestationDays, facility, method, newborns, complications, comment } = outcome
  return {
    date: date ?? fallbackDate ?? undefined,
    gestation: gestationWeeks === null ? undefined : { weeks: gestationWeeks, days: gestationDays ?? undefined },
    facility: facility ?? undefined,
    method: method ?? undefined,
    newborns: newborns ?? undefined,
    complications: complications ?? undefined,
    comment: comment ?? undefined,
  }
}

const { caseId, ...eventFields } = getTableColumns(caseEvent)
const significantEventDate = sql`case
  when ${caseEvent.eventType} like 'school_lesson_%' then ${caseEvent.actualStartDate}
  when ${caseEvent.eventType} in ('first_screening_pc', 'kdc_referral') then
    coalesce(${caseEvent.referralDate}, ${caseEvent.scheduledDate}, ${caseEvent.actualStartDate}, ${caseEvent.referenceDate})
  when ${caseEvent.eventType} = 'tmk' then
    coalesce(${caseEvent.actualStartDate}, ${caseEvent.scheduledDate}, ${caseEvent.targetStartDate})
  else coalesce(${caseEvent.actualStartDate}, ${caseEvent.scheduledDate}, ${caseEvent.targetStartDate}, ${caseEvent.referenceDate})
end`
const readOnly = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const

type SqlPatientRow = {
  id: string
  last_name: string | null
  first_name: string | null
  patronymic: string | null
  birth_date: string | null
  local_record_number: string | null
  case_id: string | null
  case_type: 'general' | 'pregnancy' | null
  general_status: 'monitoring' | 'no_followup' | null
  reason: string | null
  created_at: string | null
  pregnancy_status: 'active' | 'delivered' | 'transferred' | 'dropped' | 'terminated' | null
  high_risk: boolean | null
  reg_date: string | null
  outcome_date: string | null
  calculated_lmp_date: string | null
  leave_start: string | null
  leave_end: string | null
  edd: string | null
  gestation_days: number | null
}

function cohortSql(cohort: Cohort): SQL {
  switch (cohort) {
    case 'active':
      return sql`c.case_type = 'pregnancy' and p.status = 'active'`
    case 'high-risk':
      return sql`c.case_type = 'pregnancy' and p.status = 'active' and p.high_risk = true`
    case 'outcomes':
      return sql`c.case_type = 'pregnancy' and p.status <> 'active'`
    case 'monitoring':
      return sql`c.case_type = 'general' and c.general_status = 'monitoring'`
    case 'all':
      return sql`true`
  }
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
    const cohort = query.cohort ?? (ws.defaultCaseType === 'pregnancy' ? 'active' : 'monitoring')
    const direction: Direction = query.direction ?? (query.sort === 'name' ? 'asc' : 'desc')
    const cursor = query.cursor ? decodeCursor(query.cursor, query.sort, direction) : null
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
      with rep as (
        select distinct on (c.patient_card_id)
          c.patient_card_id as card_id,
          c.id as case_id,
          c.case_type,
          c.general_status,
          c.reason,
          c.created_at,
          p.status as pregnancy_status,
          p.high_risk,
          p.reg_date,
          case
            when p.status = 'active' then null
            when p.status = 'delivered' then coalesce(d.delivery_date, p.outcome_date)
            else p.outcome_date
          end as outcome_date,
          p.calculated_lmp_date,
          p.leave_start,
          p.leave_end,
          p.edd
        from patient_case c
        inner join patient_card card on card.id = c.patient_card_id
        left join obgyn.pregnancy_case p on p.case_id = c.id
        left join obgyn.delivery_outcome d on d.case_id = p.case_id
        where card.workspace_id = ${workspaceId}::uuid
          and card.deleted_at is null
          and ${cohortSql(cohort)}
        order by
          c.patient_card_id,
          case when (c.case_type = 'general' and c.general_status = 'monitoring')
                 or (c.case_type = 'pregnancy' and p.status = 'active')
               then 0 else 1 end asc,
          case when c.case_type = 'pregnancy' then
            coalesce(
              case when p.status <> 'active' then
                case when p.status = 'delivered' then coalesce(d.delivery_date, p.outcome_date) else p.outcome_date end
              end,
              p.reg_date
            )
          end desc nulls last,
          case when c.case_type = 'pregnancy' then p.reg_date end desc nulls last,
          c.created_at desc,
          c.id asc
      ),
      matched as (
        select
          card.id,
          per.last_name,
          per.first_name,
          per.patronymic,
          per.birth_date,
          card.local_record_number,
          rep.case_id,
          rep.case_type,
          rep.general_status,
          rep.reason,
          rep.created_at,
          rep.pregnancy_status,
          rep.high_risk,
          rep.reg_date,
          rep.outcome_date,
          rep.calculated_lmp_date,
          rep.leave_start,
          rep.leave_end,
          rep.edd,
          case
            when rep.case_type = 'pregnancy'
             and rep.pregnancy_status = 'active'
             and rep.edd is not null
             and rep.calculated_lmp_date is not null
             and ${effectiveAsOf}::date >= rep.calculated_lmp_date
            then (${effectiveAsOf}::date - rep.calculated_lmp_date)::int
          end as gestation_days
        from patient_card card
        inner join person per on per.id = card.person_id
        ${joinKind} rep on rep.card_id = card.id
        where card.workspace_id = ${workspaceId}::uuid
          and card.deleted_at is null
          and ${searchFilter}
      )
    `

    const matchedCountResult = await tx.execute<{ total: number }>(sql`
      ${matchedCte}
      select count(*)::int as total from matched
    `)
    const matchedCards = matchedCountResult.rows[0]?.total ?? 0

    const dirSql = direction === 'asc' ? sql.raw('asc') : sql.raw('desc')
    const nameDir: Direction = query.sort === 'name' ? direction : 'asc'
    const nameDirSql = nameDir === 'asc' ? sql.raw('asc') : sql.raw('desc')

    const orderBy =
      query.sort === 'name'
        ? sql`
            m.last_name collate "ru-x-icu" ${nameDirSql} nulls last,
            m.first_name collate "ru-x-icu" ${nameDirSql} nulls last,
            m.patronymic collate "ru-x-icu" ${nameDirSql} nulls last,
            m.id asc
          `
        : query.sort === 'registration'
          ? sql`
              m.reg_date ${dirSql} nulls last,
              m.last_name collate "ru-x-icu" asc nulls last,
              m.first_name collate "ru-x-icu" asc nulls last,
              m.patronymic collate "ru-x-icu" asc nulls last,
              m.id asc
            `
          : query.sort === 'birth'
            ? sql`
                m.birth_date ${dirSql} nulls last,
                m.last_name collate "ru-x-icu" asc nulls last,
                m.first_name collate "ru-x-icu" asc nulls last,
                m.patronymic collate "ru-x-icu" asc nulls last,
                m.id asc
              `
            : sql`
                m.gestation_days ${dirSql} nulls last,
                m.last_name collate "ru-x-icu" asc nulls last,
                m.first_name collate "ru-x-icu" asc nulls last,
                m.patronymic collate "ru-x-icu" asc nulls last,
                m.id asc
              `

    let cursorFilter = sql`true`
    if (cursor) {
      const nameKeys: KeysetTerm[] = [
        { expr: sql`m.last_name collate "ru-x-icu"`, direction: nameDir, value: cursor.lastName, cast: 'text' },
        { expr: sql`m.first_name collate "ru-x-icu"`, direction: nameDir, value: cursor.firstName, cast: 'text' },
        { expr: sql`m.patronymic collate "ru-x-icu"`, direction: nameDir, value: cursor.patronymic, cast: 'text' },
      ]
      const keys: KeysetTerm[] =
        query.sort === 'name'
          ? nameKeys
          : query.sort === 'registration'
            ? [{ expr: sql`m.reg_date`, direction, value: cursor.key, cast: 'date' }, ...nameKeys]
            : query.sort === 'birth'
              ? [{ expr: sql`m.birth_date`, direction, value: cursor.key, cast: 'date' }, ...nameKeys]
              : [{ expr: sql`m.gestation_days`, direction, value: cursor.key, cast: 'int' }, ...nameKeys]
      cursorFilter = afterCursorSql(keys, sql`m.id`, cursor.id)
    }

    const pageResult = await tx.execute<SqlPatientRow>(sql`
      ${matchedCte}
      select
        m.id,
        m.last_name,
        m.first_name,
        m.patronymic,
        to_char(m.birth_date, 'YYYY-MM-DD') as birth_date,
        m.local_record_number,
        m.case_id,
        m.case_type,
        m.general_status,
        m.reason,
        to_char(m.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as created_at,
        m.pregnancy_status,
        m.high_risk,
        to_char(m.reg_date, 'YYYY-MM-DD') as reg_date,
        to_char(m.outcome_date, 'YYYY-MM-DD') as outcome_date,
        to_char(m.calculated_lmp_date, 'YYYY-MM-DD') as calculated_lmp_date,
        to_char(m.leave_start, 'YYYY-MM-DD') as leave_start,
        to_char(m.leave_end, 'YYYY-MM-DD') as leave_end,
        to_char(m.edd, 'YYYY-MM-DD') as edd,
        m.gestation_days
      from matched m
      where ${cursorFilter}
      order by ${orderBy}
      limit ${query.limit + 1}
    `)

    const hasMore = pageResult.rows.length > query.limit
    const pageRows = hasMore ? pageResult.rows.slice(0, query.limit) : pageResult.rows

    const rows: PatientList['rows'] = pageRows.map(row => {
      let observation: ObservationInput | null = null
      if (row.case_id && row.case_type === 'general' && row.general_status && row.created_at) {
        observation = {
          id: row.case_id,
          reason: row.reason,
          caseType: 'general',
          status: row.general_status,
          createdAt: row.created_at,
        }
      } else if (row.case_id && row.case_type === 'pregnancy' && row.pregnancy_status && row.created_at) {
        observation = {
          id: row.case_id,
          reason: row.reason,
          caseType: 'pregnancy',
          status: row.pregnancy_status,
          highRisk: Boolean(row.high_risk),
          regDate: row.reg_date,
          outcomeDate: row.outcome_date,
          calculatedLmpDate: row.calculated_lmp_date,
          leaveStart: row.leave_start,
          leaveEnd: row.leave_end,
          edd: row.edd,
          createdAt: row.created_at,
        }
      }
      return {
        id: row.id,
        lastName: row.last_name,
        firstName: row.first_name,
        patronymic: row.patronymic,
        birthDate: row.birth_date,
        localRecordNumber: row.local_record_number,
        age: ageOn(row.birth_date, observation ? observationDate(observation, effectiveAsOf) : effectiveAsOf),
        observation: observation && displayObservation(observation, effectiveAsOf),
      }
    })

    let nextCursor: string | null = null
    if (hasMore && pageRows.length) {
      const last = pageRows[pageRows.length - 1]
      const key =
        query.sort === 'name'
          ? null
          : query.sort === 'registration'
            ? last.reg_date
            : query.sort === 'birth'
              ? last.birth_date
              : last.gestation_days
      nextCursor = encodeCursor({
        v: 1,
        sort: query.sort,
        direction,
        asOf: effectiveAsOf,
        key,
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
    await requireWorkspace(tx, actor, workspaceId)
    const [patient] = await tx
      .select({
        ...patientFields,
        personId: person.id,
        customFields: patientCard.customFields,
        obgyn: { rhFactor: obgynCard.rhFactor },
      })
      .from(patientCard)
      .innerJoin(person, eq(patientCard.personId, person.id))
      .leftJoin(obgynCard, eq(obgynCard.cardId, patientCard.id))
      .where(and(eq(patientCard.workspaceId, workspaceId), eq(patientCard.id, cardId), isNull(patientCard.deletedAt)))
    if (!patient) throw notFound('This patient card is unavailable in the workspace.')

    const observations = await tx
      .select({
        observation: observationFields,
        pregnancy: getTableColumns(pregnancyCase),
        delivery: getTableColumns(delivery),
        diagnoses: obgynDiagnoses.diagnoses,
      })
      .from(patientCase)
      .leftJoin(pregnancyCase, eq(patientCase.id, pregnancyCase.caseId))
      .leftJoin(delivery, eq(pregnancyCase.caseId, delivery.caseId))
      .leftJoin(obgynDiagnoses, eq(patientCase.id, obgynDiagnoses.caseId))
      .where(eq(patientCase.patientCardId, cardId))
    const events = observations.length
      ? await tx
          .select({ caseId, event: eventFields })
          .from(caseEvent)
          .where(
            inArray(
              caseId,
              observations.map(item => item.observation.id),
            ),
          )
          .orderBy(sql`${significantEventDate} desc nulls last`, asc(caseEvent.id))
      : []

    const current: PatientDetail['current'] = []
    const history: PatientDetail['history'] = []
    const eventsByCase = new Map<string, PatientDetail['current'][number]['events']>()
    for (const { caseId, event } of events) {
      const group = eventsByCase.get(caseId)
      if (group) group.push(event)
      else eventsByCase.set(caseId, [event])
    }
    const items = observations.map(row => ({
      ...row,
      input: observationInput(row.observation, row.pregnancy, row.delivery?.date ?? null),
    }))
    for (const item of items.sort((left, right) => latestFirst(left.input, right.input))) {
      const { input, pregnancy, observation } = item
      const display = displayObservation(input, asOf)
      const group = isCurrent(input) ? current : history
      const details = {
        age: ageOn(patient.birthDate, observationDate(input, asOf)),
        events: eventsByCase.get(input.id) ?? [],
        tags: observation.tags,
        diagnoses: item.diagnoses ?? [],
      }
      if (display.caseType === 'general') {
        group.push({ ...display, ...details })
      } else if (pregnancy) {
        const { regWeeks, regDays, fetusCount, chorionCount, previousCsCount, referenceGestation } = pregnancy
        const outcome = display.status === 'delivered' ? deliveryDetails(item.delivery, display.outcomeDate) : null
        group.push({
          ...display,
          ...details,
          regWeeks,
          regDays,
          fetusCount,
          chorionCount,
          previousCsCount,
          referenceGestation,
          deliveryOutcome: outcome,
          calculatedGestationAtDelivery:
            outcome?.date && pregnancy.calculatedLmpDate
              ? calculateGestationAt(pregnancy.calculatedLmpDate, outcome.date)
              : null,
        })
      }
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
    return { ...patient, asOf, notes, linkedCards, age: ageOn(patient.birthDate, asOf), current, history }
  }, readOnly)
}
