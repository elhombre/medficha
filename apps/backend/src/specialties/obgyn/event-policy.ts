import { sql } from 'drizzle-orm'
import type { ReferenceDefinition } from '../../db/references-data.js'
import { caseEvent } from '../../db/schema.js'
import { badRequest } from '../../http-error.js'

export const schoolLessonEventTypes = [
  'school_lesson_1',
  'school_lesson_2',
  'school_lesson_3',
  'school_lesson_4',
  'school_lesson_5',
] as const

export function isSchoolLessonEventType(code: string) {
  return (schoolLessonEventTypes as readonly string[]).includes(code)
}

export function obgynEventDefinition(code: string, definition: ReferenceDefinition): ReferenceDefinition {
  return isSchoolLessonEventType(code) ? { ...(definition ?? {}), caseTypes: ['pregnancy'] } : definition
}

export function obgynEventUniqueKey(
  caseType: string,
  event: { eventType: string; status?: string | null; actualStartDate?: string | null },
  importing = false,
) {
  if (!isSchoolLessonEventType(event.eventType)) return null
  if (caseType !== 'pregnancy') {
    throw badRequest({
      code: 'event_type_case_mismatch',
      message: 'This event type is unavailable for this observation.',
    })
  }
  if (event.status !== 'completed' || (!importing && !event.actualStartDate)) {
    throw badRequest('A school lesson requires completed status and an attendance date.')
  }
  return event.eventType
}

export const obgynEventOrder = sql`case
  when ${caseEvent.uniqueKey} is not null then ${caseEvent.actualStartDate}
  when ${caseEvent.eventType} in ('first_screening_pc', 'kdc_referral') then
    coalesce(${caseEvent.referralDate}, ${caseEvent.scheduledDate}, ${caseEvent.actualStartDate}, ${caseEvent.referenceDate})
  when ${caseEvent.eventType} = 'tmk' then
    coalesce(${caseEvent.actualStartDate}, ${caseEvent.scheduledDate}, ${caseEvent.targetStartDate})
  else coalesce(${caseEvent.actualStartDate}, ${caseEvent.scheduledDate}, ${caseEvent.targetStartDate}, ${caseEvent.referenceDate})
end`

type EventDisposition = Pick<
  typeof caseEvent.$inferSelect,
  'eventType' | 'source' | 'status' | 'actualStartDate' | 'result'
>

export function obgynEventTargetCovered(
  event: EventDisposition,
  events: EventDisposition[],
  observation: { caseType: string; status: string },
) {
  if (event.source !== 'system') return false
  if (event.eventType === 'estimated_due_date') {
    return observation.caseType === 'pregnancy' && observation.status !== 'active'
  }
  return events.some(item => {
    if (item.eventType !== event.eventType || item.source !== 'manual') return false
    if (event.eventType === 'tmk') return item.status === 'scheduled' || item.status === 'completed'
    return (
      event.eventType === 'maternity_leave' &&
      (item.status === 'completed' || Boolean(item.actualStartDate || item.result?.trim()))
    )
  })
}
