import i18next from 'i18next'
import type { PatientDetail } from '../api/client'
import { formatDate, number } from '../i18n'

export type Observation = PatientDetail['current'][number]
export type Pregnancy = Extract<Observation, { caseType: 'pregnancy' }>
export type Event = Observation['events'][number]
export type Diagnosis = Observation['diagnoses'][number]

export const statusLabels: Record<Observation['status'], string> = {
  active: 'Under care',
  delivered: 'Delivered',
  transferred: 'Transferred',
  dropped: 'Discharged',
  terminated: 'Pregnancy loss or termination',
  monitoring: 'Under monitoring',
  no_followup: 'No active follow-up',
}

export const eventStatuses: Record<NonNullable<Event['status']>, string> = {
  target: 'Target',
  scheduled: 'Scheduled',
  completed: 'Completed',
  no_show: 'Did not attend',
  canceled: 'Canceled',
}

export const deliveryMethods: Record<NonNullable<NonNullable<Pregnancy['deliveryOutcome']>['method']>, string> = {
  vaginal: 'Vaginal delivery',
  planned_cs: 'Planned cesarean',
  emergency_cs: 'Emergency cesarean',
  cesarean: 'Cesarean, type unspecified',
}

export function formatGestation({ weeks, days }: { weeks: number; days?: number }) {
  const shortWeeks = i18next.t('weekShort', { number: number(weeks) })
  return days === undefined ? shortWeeks : `${shortWeeks} ${i18next.t('dayShort', { number: number(days) })}`
}

export function patientName({
  lastName,
  firstName,
  patronymic,
}: Pick<PatientDetail, 'lastName' | 'firstName' | 'patronymic'>) {
  return [lastName, firstName, patronymic].filter(Boolean).join(' ') || i18next.t('Name unavailable')
}

export function observationLabel(observation: Observation) {
  const status = i18next.t(statusLabels[observation.status])
  const date = observation.caseType === 'pregnancy' ? (observation.outcomeDate ?? observation.regDate) : null
  return date ? `${status} · ${formatDate(date)}` : status
}
