import { and, eq, isNull, sql } from 'drizzle-orm'
import type { CalendarProvider } from 'medlib/calendar'
import { calculatePregnancyTimeline } from 'medlib/pregnancy-timeline'
import type { z } from 'zod'
import type { Transaction } from '../../db/database.js'
import { caseEvent, patientCase } from '../../db/schema.js'
import type { deliveryOutcome } from './clinical-data.js'
import { delivery, pregnancyCase } from './schema.js'

type TimelineInputs = Pick<typeof pregnancyCase.$inferSelect, 'regDate' | 'regWeeks' | 'regDays' | 'fetusCount'>
type Timeline = Pick<
  typeof pregnancyCase.$inferSelect,
  'calculatedLmpDate' | 'leaveStart' | 'leaveEnd' | 'edd' | 'tmkPlannedDate'
>
type PregnancyChanges = Partial<Omit<typeof pregnancyCase.$inferInsert, 'caseId' | 'caseType' | keyof Timeline>> & {
  deliveryOutcome?: z.infer<typeof deliveryOutcome> | null
  deliveryDate?: string | null
}

const nominalCalendar: CalendarProvider = { isNonWorkingDay: () => false }

function calculateDates({ regDate, regWeeks, regDays, fetusCount }: TimelineInputs, highRisk: boolean): Timeline {
  if (regDate === null || regWeeks === null) {
    return { calculatedLmpDate: null, leaveStart: null, leaveEnd: null, edd: null, tmkPlannedDate: null }
  }
  const result = calculatePregnancyTimeline(
    {
      regDate,
      regWeeks,
      regDays: regDays ?? undefined,
      targetDate: regDate,
      twins: fetusCount >= 2,
      shiftEdd: false,
    },
    nominalCalendar,
  )
  return {
    calculatedLmpDate: result.calculatedLmpDate.toString(),
    leaveStart: result.nominalLeaveStart.toString(),
    leaveEnd: result.leaveEnd.toString(),
    edd: result.nominalEdd.toString(),
    tmkPlannedDate: highRisk ? result.calculatedLmpDate.add({ weeks: 34 }).toString() : null,
  }
}

async function syncTargets(tx: Transaction, caseId: string, timeline: Timeline) {
  const targets = [
    { eventType: 'maternity_leave', targetStartDate: timeline.leaveStart, targetEndDate: timeline.leaveEnd },
    { eventType: 'estimated_due_date', targetStartDate: timeline.edd, targetEndDate: null },
    { eventType: 'tmk', targetStartDate: timeline.tmkPlannedDate, targetEndDate: null },
  ]
  for (const { eventType, targetStartDate, targetEndDate } of targets) {
    if (targetStartDate === null) {
      await tx
        .delete(caseEvent)
        .where(and(eq(caseEvent.caseId, caseId), eq(caseEvent.eventType, eventType), eq(caseEvent.source, 'system')))
      continue
    }
    await tx
      .insert(caseEvent)
      .values({ caseId, eventType, source: 'system', status: 'target', targetStartDate, targetEndDate })
      .onConflictDoUpdate({
        target: [caseEvent.caseId, caseEvent.eventType],
        targetWhere: sql`source = 'system'`,
        set: { targetStartDate, targetEndDate },
      })
  }
}

async function saveDelivery(tx: Transaction, caseId: string, outcome: z.infer<typeof deliveryOutcome> | null) {
  if (outcome === null) {
    await tx.delete(delivery).where(eq(delivery.caseId, caseId))
    return
  }
  const values = {
    date: outcome.date ?? null,
    gestationWeeks: outcome.gestation?.weeks ?? null,
    gestationDays: outcome.gestation?.days ?? null,
    facility: outcome.facility ?? null,
    method: outcome.method ?? null,
    newborns: outcome.newborns ?? null,
    complications: outcome.complications ?? null,
    comment: outcome.comment ?? null,
  }
  await tx
    .insert(delivery)
    .values({ caseId, ...values })
    .onConflictDoUpdate({ target: delivery.caseId, set: values })
}

export async function savePregnancy(tx: Transaction, caseId: string, changes: PregnancyChanges) {
  const [record] = await tx
    .select({ id: patientCase.id })
    .from(patientCase)
    .where(and(eq(patientCase.id, caseId), eq(patientCase.caseType, 'pregnancy')))
    .for('update')
  if (!record) throw new Error('The pregnancy observation does not exist.')

  const [existing] = await tx.select().from(pregnancyCase).where(eq(pregnancyCase.caseId, caseId))
  const {
    status = existing?.status,
    regDate = existing?.regDate ?? null,
    regWeeks = existing?.regWeeks ?? null,
    regDays = existing?.regDays ?? null,
    fetusCount = existing?.fetusCount ?? 1,
    highRisk = fetusCount >= 2 && (existing?.fetusCount ?? 1) < 2 ? true : (existing?.highRisk ?? false),
    twinType = existing?.twinType ?? null,
    conjoinedTwins = existing?.conjoinedTwins ?? false,
    chorionCount = existing?.chorionCount ?? null,
    deliveryOutcome,
    deliveryDate,
    outcomeDate,
    ...details
  } = changes
  if (!status) throw new Error('A pregnancy status is required.')

  const source = { regDate, regWeeks, regDays, fetusCount }
  const timeline = calculateDates(source, highRisk)
  const conjoined = fetusCount === 2 && conjoinedTwins
  const resolvedTwinType = fetusCount === 2 ? (conjoined ? 'mcma' : twinType) : null
  const statusChanged = existing && existing.status !== status
  const resetOutcomeDate =
    statusChanged && (status === 'active' || status === 'delivered' || existing.status === 'delivered')
  const values = {
    ...details,
    status,
    highRisk,
    twinType: resolvedTwinType,
    conjoinedTwins: conjoined,
    chorionCount: resolvedTwinType ? (resolvedTwinType === 'dcda' ? 2 : 1) : chorionCount,
    ...source,
    ...timeline,
    outcomeDate:
      deliveryDate !== undefined
        ? null
        : outcomeDate !== undefined
          ? outcomeDate
          : resetOutcomeDate
            ? null
            : existing?.outcomeDate,
  }
  await tx
    .insert(pregnancyCase)
    .values({ caseId, ...values })
    .onConflictDoUpdate({ target: pregnancyCase.caseId, set: values })
  await syncTargets(tx, caseId, timeline)
  if (deliveryOutcome !== undefined) {
    await saveDelivery(tx, caseId, deliveryOutcome)
  } else if (deliveryDate !== undefined) {
    await tx
      .insert(delivery)
      .values({ caseId, date: deliveryDate })
      .onConflictDoUpdate({
        target: delivery.caseId,
        set: { date: deliveryDate },
      })
  } else if (existing?.status === 'delivered' && status !== 'delivered' && existing.outcomeDate) {
    // Older imports could store the delivery date on the pregnancy alone.
    const date = existing.outcomeDate
    await tx
      .insert(delivery)
      .values({ caseId, date })
      .onConflictDoUpdate({
        target: delivery.caseId,
        set: { date },
        setWhere: isNull(delivery.date),
      })
  }
}
