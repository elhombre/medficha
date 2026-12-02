import { eq, getTableColumns } from 'drizzle-orm'
import { calculateGestationAt } from 'medlib/pregnancy-timeline'
import type { Transaction } from '../../db/database.js'
import { patientCase } from '../../db/schema.js'
import type { PatientDetail } from '../../patients/patient-contract.js'
import {
  displayObservation,
  isCurrent,
  latestFirst,
  type ObservationInput,
  observationDate,
} from './patient-presentation.js'
import { delivery, pregnancyCase } from './schema.js'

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
  fetusCount: pregnancyCase.fetusCount,
  chorionCount: pregnancyCase.chorionCount,
  regDate: pregnancyCase.regDate,
  outcomeDate: pregnancyCase.outcomeDate,
  calculatedLmpDate: pregnancyCase.calculatedLmpDate,
  leaveStart: pregnancyCase.leaveStart,
  leaveEnd: pregnancyCase.leaveEnd,
  edd: pregnancyCase.edd,
}

type ObservationRow = Pick<typeof patientCase.$inferSelect, keyof typeof observationFields>
type PregnancyRow = Pick<typeof pregnancyCase.$inferSelect, keyof typeof pregnancyFields>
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

type FieldsFor<T> = T extends unknown ? Omit<T, 'age' | 'diagnoses' | 'events'> : never
type CasePresentation = {
  display: FieldsFor<PatientDetail['current'][number]>
  current: boolean
  date: string | null
}

export async function readObgynObservations(
  tx: Transaction,
  cardId: string,
  asOf: string,
): Promise<CasePresentation[]> {
  const observations = await tx
    .select({
      observation: observationFields,
      pregnancy: getTableColumns(pregnancyCase),
      delivery: getTableColumns(delivery),
    })
    .from(patientCase)
    .leftJoin(pregnancyCase, eq(patientCase.id, pregnancyCase.caseId))
    .leftJoin(delivery, eq(pregnancyCase.caseId, delivery.caseId))
    .where(eq(patientCase.patientCardId, cardId))
  const items = observations.map(row => ({
    ...row,
    input: observationInput(row.observation, row.pregnancy, row.delivery?.date ?? null),
  }))
  return items
    .sort((left, right) => latestFirst(left.input, right.input))
    .map(({ input, pregnancy, observation, delivery }) => {
      const display = displayObservation(input, asOf)
      const current = isCurrent(input)
      const date = observationDate(input, asOf)
      if (display.caseType === 'general') {
        return { current, date, display: { ...display, tags: observation.tags } }
      }
      if (!pregnancy) throw new Error('The pregnancy observation is missing its clinical data.')
      const { regWeeks, regDays, twinType, conjoinedTwins, previousCsCount, referenceGestation } = pregnancy
      const outcome = display.status === 'delivered' ? deliveryDetails(delivery, display.outcomeDate) : null
      return {
        current,
        date,
        display: {
          ...display,
          tags: observation.tags,
          regWeeks,
          regDays,
          twinType,
          conjoinedTwins,
          previousCsCount,
          referenceGestation,
          deliveryOutcome: outcome,
          calculatedGestationAtDelivery:
            outcome?.date && pregnancy.calculatedLmpDate
              ? calculateGestationAt(pregnancy.calculatedLmpDate, outcome.date)
              : null,
        },
      }
    })
}
