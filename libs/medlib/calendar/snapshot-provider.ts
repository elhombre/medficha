import type { Temporal } from '@js-temporal/polyfill'
import { normalizeRegionCode } from './region-codes.js'
import type { CalendarCacheSnapshot, CalendarProvider } from './types.js'

// Fixed holidays under Article 112 of the Russian Labor Code, used when the year is missing from the cache.
const FALLBACK_FIXED_HOLIDAYS = new Set([
  '01-01',
  '01-02',
  '01-03',
  '01-04',
  '01-05',
  '01-06',
  '01-07',
  '01-08',
  '02-23',
  '03-08',
  '05-01',
  '05-09',
  '06-12',
  '11-04',
])

const TRANSFERABLE_HOLIDAYS = new Set(['02-23', '03-08', '05-01', '05-09', '06-12', '11-04'])

interface CompiledRegionSets {
  readonly nonWorking: ReadonlySet<string>
  readonly workingWeekends: ReadonlySet<string>
}

interface CompiledYearSets {
  readonly federalNonWorking: ReadonlySet<string>
  readonly federalWorkingWeekends: ReadonlySet<string>
  readonly regions: ReadonlyMap<string, CompiledRegionSets>
}

export class SnapshotCalendarProvider implements CalendarProvider {
  private compiledYears: ReadonlyMap<number, CompiledYearSets> = new Map()

  constructor(snapshot?: CalendarCacheSnapshot) {
    if (snapshot) {
      this.updateSnapshot(snapshot)
    }
  }

  /**
   * Atomically replaces the in-memory calendar data when the JSON snapshot is updated.
   */
  public updateSnapshot(snapshot: CalendarCacheSnapshot): void {
    const nextMap = new Map<number, CompiledYearSets>()

    for (const [yearStr, data] of Object.entries(snapshot.years)) {
      const year = Number(yearStr)
      if (!Number.isInteger(year)) continue

      const regionsMap = new Map<string, CompiledRegionSets>()

      for (const [rawRegion, block] of Object.entries(data.regions ?? {})) {
        const isoRegion = normalizeRegionCode(rawRegion)
        if (!isoRegion) continue

        regionsMap.set(isoRegion, {
          nonWorking: new Set(block.nonWorkingDays),
          workingWeekends: new Set(block.workingWeekends),
        })
      }

      nextMap.set(year, {
        federalNonWorking: new Set(data.federal.nonWorkingDays),
        federalWorkingWeekends: new Set(data.federal.workingWeekends),
        regions: regionsMap,
      })
    }

    this.compiledYears = nextMap
  }

  public isNonWorkingDay(date: Temporal.PlainDate, regionCode?: string): boolean {
    const yearData = this.compiledYears.get(date.year)

    if (!yearData) {
      return this.isFallbackNonWorkingDay(date)
    }

    const isoDate = date.toString() // 'YYYY-MM-DD'
    const isoRegion = normalizeRegionCode(regionCode)
    const regionData = isoRegion ? yearData.regions.get(isoRegion) : undefined

    // 1. Working Saturdays and Sundays take priority.
    if (yearData.federalWorkingWeekends.has(isoDate) || regionData?.workingWeekends.has(isoDate)) {
      return false
    }

    // 2. Federal and regional holidays and rescheduled days off.
    if (yearData.federalNonWorking.has(isoDate) || regionData?.nonWorking.has(isoDate)) {
      return true
    }

    // 3. Standard ISO week weekends (6 = Saturday, 7 = Sunday).
    return date.dayOfWeek === 6 || date.dayOfWeek === 7
  }

  private isFallbackNonWorkingDay(date: Temporal.PlainDate): boolean {
    if (date.dayOfWeek === 6 || date.dayOfWeek === 7) return true

    const mmDd = date.toString().slice(5) // 'MM-DD'
    if (FALLBACK_FIXED_HOLIDAYS.has(mmDd)) return true

    if (date.dayOfWeek === 1) {
      const prevSun = date.subtract({ days: 1 }).toString().slice(5)
      const prevSat = date.subtract({ days: 2 }).toString().slice(5)
      if (TRANSFERABLE_HOLIDAYS.has(prevSun) || TRANSFERABLE_HOLIDAYS.has(prevSat)) {
        return true
      }
    }

    return false
  }
}
