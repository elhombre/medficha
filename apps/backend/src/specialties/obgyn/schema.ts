import { sql } from 'drizzle-orm'
import { boolean, check, date, foreignKey, integer, jsonb, pgSchema, smallint, text, uuid } from 'drizzle-orm/pg-core'
import type { z } from 'zod'
import { patientCard, patientCase } from '../../db/schema.js'
import {
  deliveryMethods,
  type deliveryOutcome,
  type diagnoses,
  pregnancyStatuses,
  type referenceGestation,
  rhFactors,
} from './clinical-data.js'

export const obgyn = pgSchema('obgyn')
export const pregnancyStatus = obgyn.enum('pregnancy_status', pregnancyStatuses)
export const rhFactor = obgyn.enum('rh_factor', rhFactors)
export const deliveryMethod = obgyn.enum('delivery_method', deliveryMethods)

export const obgynCard = obgyn.table('card_details', {
  cardId: uuid('card_id')
    .primaryKey()
    .references(() => patientCard.id, { onDelete: 'cascade' }),
  rhFactor: rhFactor('rh_factor').notNull(),
})

export const obgynDiagnoses = obgyn.table('case_diagnoses', {
  caseId: uuid('case_id')
    .primaryKey()
    .references(() => patientCase.id, { onDelete: 'cascade' }),
  diagnoses: jsonb().$type<z.infer<typeof diagnoses>>().notNull(),
})

export const pregnancyCase = obgyn.table(
  'pregnancy_case',
  {
    caseId: uuid('case_id').primaryKey(),
    caseType: text('case_type').$type<'pregnancy'>().notNull().default('pregnancy'),
    status: pregnancyStatus().notNull(),
    highRisk: boolean('high_risk').notNull().default(false),
    previousCsCount: smallint('previous_cs_count'),
    regDate: date('reg_date'),
    regWeeks: smallint('reg_weeks'),
    regDays: smallint('reg_days'),
    fetusCount: integer('fetus_count').notNull().default(1),
    chorionCount: integer('chorion_count'),
    referenceGestation: jsonb('reference_gestation').$type<z.infer<typeof referenceGestation>>(),
    outcomeDate: date('outcome_date'),
    calculatedLmpDate: date('calculated_lmp_date'),
    leaveStart: date('leave_start'),
    leaveEnd: date('leave_end'),
    edd: date(),
    tmkPlannedDate: date('tmk_planned_date'),
  },
  table => [
    foreignKey({
      columns: [table.caseId, table.caseType],
      foreignColumns: [patientCase.id, patientCase.caseType],
    }).onDelete('cascade'),
    check('pregnancy_case_type', sql`${table.caseType} = 'pregnancy'`),
    check('pregnancy_case_registration_weeks', sql`${table.regWeeks} between 0 and 45`),
    check('pregnancy_case_registration_days', sql`${table.regDays} between 0 and 6`),
    check('pregnancy_case_previous_cs_count', sql`${table.previousCsCount} >= 0`),
    check('pregnancy_case_fetus_count', sql`${table.fetusCount} >= 1`),
    check('pregnancy_case_chorion_count', sql`${table.chorionCount} between 1 and ${table.fetusCount}`),
  ],
)

export const delivery = obgyn.table(
  'delivery_outcome',
  {
    caseId: uuid('case_id')
      .primaryKey()
      .references(() => pregnancyCase.caseId, { onDelete: 'cascade' }),
    date: date('delivery_date'),
    gestationWeeks: smallint('gestation_weeks'),
    gestationDays: smallint('gestation_days'),
    facility: text(),
    method: deliveryMethod(),
    newborns: jsonb().$type<NonNullable<z.infer<typeof deliveryOutcome>['newborns']>>(),
    complications: text(),
    comment: text(),
  },
  table => [
    check('delivery_gestation_weeks', sql`${table.gestationWeeks} between 0 and 45`),
    check(
      'delivery_gestation_days',
      sql`${table.gestationDays} is null or (${table.gestationWeeks} is not null and ${table.gestationDays} between 0 and 6)`,
    ),
  ],
)
