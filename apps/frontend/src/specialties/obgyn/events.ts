import type { ReferenceEntry } from '../../api/client'
import type { Event, Observation } from '../../patients/patient-format'
import { isEventTypeDefinition } from '../../references/reference-helpers'

const schoolLessonCodes = [
  'school_lesson_1',
  'school_lesson_2',
  'school_lesson_3',
  'school_lesson_4',
  'school_lesson_5',
] as const

export function isSchoolLessonCode(code: string) {
  return (schoolLessonCodes as readonly string[]).includes(code)
}

function programLabel(entry?: ReferenceEntry) {
  if (!entry || !isSchoolLessonCode(entry.code) || !isEventTypeDefinition(entry.definition)) return undefined
  return entry.definition.programWeeks
}

function canAdd(code: string, observation: Observation) {
  if (code === 'estimated_due_date') return false
  return (
    !isSchoolLessonCode(code) ||
    (observation.caseType === 'pregnancy' && !observation.events.some(event => event.eventType === code))
  )
}

function defaultStatus(code: string): Event['status'] {
  return ['first_screening_pc', 'kdc_referral', 'tmk'].includes(code) ? 'target' : 'completed'
}

function visible(item: Observation) {
  return item.events.filter(event => {
    const isTimelineDate =
      event.source === 'system' && ['estimated_due_date', 'maternity_leave'].includes(event.eventType)
    return item.caseType !== 'pregnancy' || !isTimelineDate
  })
}

function groupBy(event: Event) {
  return event.eventType === 'tmk' ? event.eventType : null
}

function groupMemberLabel(event: Event) {
  if (event.source === 'system' || event.status === 'target') return 'Target record'
  if (event.status === 'completed' || event.actualStartDate || event.result) return 'Outcome record'
  if (event.scheduledDate || event.status === 'scheduled') return 'Appointment record'
  return 'Consultation record'
}

export const obgynEvents = {
  attendanceOnly: isSchoolLessonCode,
  attendanceDateLabel: 'Class date',
  programLabel,
  canAdd,
  defaultStatus,
  visible,
  groupBy,
  groupMemberLabel,
  groupFallback: 'Telemedicine consultation',
}
