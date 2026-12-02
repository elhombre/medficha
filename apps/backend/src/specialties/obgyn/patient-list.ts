import { and, type SQL, sql } from 'drizzle-orm'
import { badRequest } from '../../http-error.js'
import type { PatientListQuery } from '../../patients/patient-contract.js'
import { displayObservation, type ObservationInput, observationDate } from './patient-presentation.js'

type Cohort = NonNullable<PatientListQuery['cohort']>
type Sort = PatientListQuery['sort']
type Mode = 'general' | 'pregnancy'

const cohorts: Record<Mode, readonly Cohort[]> = {
  pregnancy: ['active', 'high-risk', 'outcomes', 'all'],
  general: ['monitoring', 'all'],
}

const clinicalSorts = {
  registration: { expr: sql`m.reg_date`, cast: 'date' },
  gestation: { expr: sql`m.gestation_days`, cast: 'int' },
  'leave-start': { expr: sql`m.leave_start`, cast: 'date' },
} as const

export function obgynListCriteria(mode: Mode, query: PatientListQuery) {
  const available = cohorts[mode]
  const cohort = query.cohort ?? available[0]
  if (!available.includes(cohort)) throw badRequest('This cohort is unavailable in the workspace.')
  const { leaveStartFrom, leaveStartTo, diagnosisCode } = query
  if (mode !== 'pregnancy' && (query.sort === 'leave-start' || leaveStartFrom || leaveStartTo)) {
    throw badRequest('Leave-start sorting and filtering are available in pregnancy journals.')
  }
  if (mode !== 'pregnancy' && query.multiplePregnancy !== undefined) {
    throw badRequest('Multiple pregnancy filtering is available in pregnancy journals.')
  }
  if (leaveStartFrom && leaveStartTo && leaveStartFrom > leaveStartTo) {
    throw badRequest('The leave-start range must end on or after its start.')
  }
  const multiplePregnancy = query.multiplePregnancy === 'true'
  return {
    cohort,
    direction: query.direction ?? (query.sort === 'name' || query.sort === 'leave-start' ? 'asc' : 'desc'),
    filter: and(
      leaveStartFrom ? sql`rep.leave_start >= ${leaveStartFrom}::date` : undefined,
      leaveStartTo ? sql`rep.leave_start <= ${leaveStartTo}::date` : undefined,
      multiplePregnancy ? sql`rep.fetus_count >= 2` : undefined,
      diagnosisCode
        ? sql`exists (select 1 from case_finding finding where finding.case_id = rep.case_id and finding.code = ${diagnosisCode})`
        : undefined,
    ),
    filterKey:
      leaveStartFrom || leaveStartTo || diagnosisCode || multiplePregnancy
        ? JSON.stringify([
            leaveStartFrom,
            leaveStartTo,
            ...(diagnosisCode ? [diagnosisCode] : []),
            ...(multiplePregnancy ? [true] : []),
          ])
        : undefined,
  } as const
}

export function obgynListSort(sort: Sort) {
  return sort === 'name' || sort === 'birth' ? null : clinicalSorts[sort]
}

export type ObgynListRow = {
  case_id: string | null
  case_type: 'general' | 'pregnancy' | null
  general_status: 'monitoring' | 'no_followup' | null
  reason: string | null
  created_at: string | null
  pregnancy_status: 'active' | 'delivered' | 'transferred' | 'dropped' | 'terminated' | null
  high_risk: boolean | null
  fetus_count: number | null
  chorion_count: number | null
  reg_date: string | null
  outcome_date: string | null
  calculated_lmp_date: string | null
  leave_start: string | null
  leave_end: string | null
  edd: string | null
}

function cohortSql(cohort: Cohort, mode: Mode): SQL {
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
      return sql`c.case_type = ${mode}`
  }
}

export function obgynRepresentativeCases(workspaceId: string, cohort: Cohort, effectiveAsOf: string, mode: Mode) {
  return sql`
    select distinct on (c.patient_card_id)
      c.patient_card_id as card_id,
      c.id as case_id,
      c.case_type,
      c.general_status,
      c.reason,
      c.created_at,
      p.status as pregnancy_status,
      p.high_risk,
      p.fetus_count,
      p.chorion_count,
      p.reg_date,
      case
        when p.status = 'active' then null
        when p.status = 'delivered' then coalesce(d.delivery_date, p.outcome_date)
        else p.outcome_date
      end as outcome_date,
      p.calculated_lmp_date,
      case when p.edd is not null then p.leave_start end as leave_start,
      p.leave_end,
      p.edd,
      case
        when c.case_type = 'pregnancy'
         and p.status = 'active'
         and p.edd is not null
         and p.calculated_lmp_date is not null
         and ${effectiveAsOf}::date >= p.calculated_lmp_date
        then (${effectiveAsOf}::date - p.calculated_lmp_date)::int
      end as gestation_days
    from patient_case c
    inner join patient_card card on card.id = c.patient_card_id
    left join obgyn.pregnancy_case p on p.case_id = c.id
    left join obgyn.delivery_outcome d on d.case_id = p.case_id
    where card.workspace_id = ${workspaceId}::uuid
      and card.deleted_at is null
      and ${cohortSql(cohort, mode)}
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
  `
}

export const obgynListColumns = sql`
  m.case_id,
  m.case_type,
  m.general_status,
  m.reason,
  to_char(m.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as created_at,
  m.pregnancy_status,
  m.high_risk,
  m.fetus_count,
  m.chorion_count,
  to_char(m.reg_date, 'YYYY-MM-DD') as reg_date,
  to_char(m.outcome_date, 'YYYY-MM-DD') as outcome_date,
  to_char(m.calculated_lmp_date, 'YYYY-MM-DD') as calculated_lmp_date,
  to_char(m.leave_start, 'YYYY-MM-DD') as leave_start,
  to_char(m.leave_end, 'YYYY-MM-DD') as leave_end,
  to_char(m.edd, 'YYYY-MM-DD') as edd
`

export function obgynListObservation(row: ObgynListRow, asOf: string) {
  let observation: ObservationInput | null = null
  if (row.case_id && row.case_type === 'general' && row.general_status && row.created_at) {
    observation = {
      id: row.case_id,
      reason: row.reason,
      caseType: 'general',
      status: row.general_status,
      createdAt: row.created_at,
    }
  } else if (
    row.case_id &&
    row.case_type === 'pregnancy' &&
    row.pregnancy_status &&
    row.created_at &&
    row.fetus_count !== null
  ) {
    observation = {
      id: row.case_id,
      reason: row.reason,
      caseType: 'pregnancy',
      status: row.pregnancy_status,
      highRisk: Boolean(row.high_risk),
      fetusCount: row.fetus_count,
      chorionCount: row.chorion_count,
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
    display: observation && displayObservation(observation, asOf),
    date: observation ? observationDate(observation, asOf) : asOf,
  }
}
