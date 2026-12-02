import type { Temporal } from '@js-temporal/polyfill'
import type { CalendarProvider } from '../calendar/index.js'

export type { CalendarProvider }

/** A Temporal.PlainDate or an ISO date string in 'YYYY-MM-DD' format. */
export type PlainDateInput = Temporal.PlainDate | string

/** Obstetric gestational age in completed weeks and days. */
export interface GestationAge {
  readonly weeks: number
  readonly days: number
}

/** Statutory week for opening the electronic sick leave certificate under Russian Ministry of Health Order No. 1089n. */
export type LeaveStartWeek = 28 | 30

/** Statutory duration of maternity leave in calendar days. */
export type LeaveDurationDays = 140 | 194

export interface PregnancyTimelineInput {
  /** Date of antenatal registration. */
  regDate: PlainDateInput
  /** Completed weeks of pregnancy at registration. */
  regWeeks: number
  /** Additional days of gestation at registration (0–6, defaults to 0). */
  regDays?: number
  /** Multiple pregnancy or twins (defaults to false). */
  twins?: boolean
  /** Whether to shift the estimated due date by the number of days leave is postponed (defaults to true). */
  shiftEdd?: boolean
  /** User's region code (e.g. 'RU-TA', '16', or '77'). */
  regionCode?: string
  /** Date for which to calculate gestational age (defaults to today). */
  targetDate?: PlainDateInput
}

export interface PregnancyTimelineResult {
  /** Estimated first day of the last menstrual period. */
  readonly calculatedLmpDate: Temporal.PlainDate
  /** Obstetric gestational age on the target date. */
  readonly currentGestation: GestationAge
  /** Nominal due date, exactly 280 days (40 weeks) from the last menstrual period. */
  readonly nominalEdd: Temporal.PlainDate
  /** Estimated due date after applying the shiftEdd option. */
  readonly edd: Temporal.PlainDate
  /** Statutory week for starting maternity leave (28 for twins, 30 for a singleton). */
  readonly leaveStartWeek: LeaveStartWeek
  /** Nominal maternity leave start date before adjusting for weekends and holidays. */
  readonly nominalLeaveStart: Temporal.PlainDate
  /** Actual electronic sick leave certificate start date, moved forward to the first working day if needed. */
  readonly leaveStart: Temporal.PlainDate
  /** Number of days maternity leave was postponed due to weekends or holidays. */
  readonly shiftedDays: number
  /** Last day covered by the electronic sick leave certificate (inclusive). */
  readonly leaveEnd: Temporal.PlainDate
  /** Total maternity leave duration in calendar days (140 or 194). */
  readonly leaveDurationDays: LeaveDurationDays
}
