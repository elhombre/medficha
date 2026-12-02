import { Temporal } from '@js-temporal/polyfill'
import type {
  CalendarProvider,
  GestationAge,
  LeaveDurationDays,
  LeaveStartWeek,
  PlainDateInput,
  PregnancyTimelineInput,
  PregnancyTimelineResult,
} from './types.js'

const MAX_SHIFT_DAYS = 30
const SINGLETON_GESTATION_DAYS = 280

function toPlainDate(value: PlainDateInput): Temporal.PlainDate {
  return value instanceof Temporal.PlainDate ? value : Temporal.PlainDate.from(value)
}

export function calculateGestationAt(start: PlainDateInput, target: PlainDateInput): GestationAge | null {
  const startDate = toPlainDate(start)
  const targetDate = toPlainDate(target)
  if (Temporal.PlainDate.compare(targetDate, startDate) < 0) return null

  const { weeks, days } = targetDate.since(startDate, { largestUnit: 'weeks' })
  return { weeks, days }
}

function shiftToWorkingDay(
  startDate: Temporal.PlainDate,
  calendar: CalendarProvider,
  regionCode?: string,
): Temporal.PlainDate {
  let current = startDate
  let shifted = 0

  while (calendar.isNonWorkingDay(current, regionCode)) {
    if (shifted >= MAX_SHIFT_DAYS) {
      throw new Error(
        `Could not find a working day within ${MAX_SHIFT_DAYS} days of ${startDate.toString()}. Check the CalendarProvider configuration.`,
      )
    }
    current = current.add({ days: 1 })
    shifted += 1
  }

  return current
}

/**
 * Calculates the estimated last menstrual period, gestational age, due date, and maternity leave dates
 * under Russian Ministry of Health Order No. 1089n.
 */
export function calculatePregnancyTimeline(
  input: PregnancyTimelineInput,
  calendar: CalendarProvider,
): PregnancyTimelineResult {
  const { regDate, regWeeks, regDays = 0, twins = false, shiftEdd = true, regionCode, targetDate } = input

  if (!Number.isInteger(regWeeks) || regWeeks < 0) {
    throw new RangeError('regWeeks must be a non-negative integer.')
  }
  if (!Number.isInteger(regDays) || regDays < 0 || regDays > 6) {
    throw new RangeError('regDays must be an integer from 0 to 6.')
  }

  const dReg = toPlainDate(regDate)
  const dTarget = targetDate ? toPlainDate(targetDate) : Temporal.Now.plainDateISO()

  // 1. Estimated first day of the last menstrual period.
  const calculatedLmpDate = dReg.subtract({ weeks: regWeeks, days: regDays })

  const currentGestation = calculateGestationAt(calculatedLmpDate, dTarget)
  if (!currentGestation) {
    throw new RangeError(
      `The target date (${dTarget.toString()}) cannot be earlier than the estimated start of the last menstrual period (${calculatedLmpDate.toString()}).`,
    )
  }

  // 3. Maternity leave parameters under Russian Ministry of Health Order No. 1089n.
  const leaveStartWeek: LeaveStartWeek = twins ? 28 : 30
  const leaveDurationDays: LeaveDurationDays = twins ? 194 : 140

  const nominalLeaveStart = calculatedLmpDate.add({ weeks: leaveStartWeek })
  const leaveStart = shiftToWorkingDay(nominalLeaveStart, calendar, regionCode)
  const shiftedDays = leaveStart.since(nominalLeaveStart, {
    largestUnit: 'days',
  }).days

  // 4. Estimated due date (40 weeks or 280 days), with an optional shift.
  const nominalEdd = calculatedLmpDate.add({ days: SINGLETON_GESTATION_DAYS })
  const edd = shiftEdd ? nominalEdd.add({ days: shiftedDays }) : nominalEdd

  // The first day of the certificate counts toward the total leave duration.
  const leaveEnd = leaveStart.add({ days: leaveDurationDays - 1 })

  return {
    calculatedLmpDate,
    currentGestation,
    nominalEdd,
    edd,
    leaveStartWeek,
    nominalLeaveStart,
    leaveStart,
    shiftedDays,
    leaveEnd,
    leaveDurationDays,
  }
}
