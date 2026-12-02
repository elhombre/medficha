import type { Temporal } from '@js-temporal/polyfill'

export interface YearCalendarBlock {
  /** Holidays and rescheduled days off ('YYYY-MM-DD'). */
  readonly nonWorkingDays: readonly string[]
  /** Saturdays and Sundays designated as working days by Russian government decrees ('YYYY-MM-DD'). */
  readonly workingWeekends: readonly string[]
}

export interface YearCalendarData {
  readonly federal: YearCalendarBlock
  /** Keyed by ISO 3166-2:RU region code ('RU-TA', 'RU-MOW'). */
  readonly regions?: Readonly<Record<string, YearCalendarBlock>>
}

export interface CalendarCacheSnapshot {
  readonly generatedAt: string
  /** Keyed by year as a string ('2026', '2027', '2028'). */
  readonly years: Readonly<Record<string, YearCalendarData>>
}

export interface CalendarProvider {
  isNonWorkingDay(date: Temporal.PlainDate, regionCode?: string): boolean
}
