import { calculateGestationAt } from 'medlib/pregnancy-timeline'
import type { Observation } from './patient-contract.js'

type PregnancyObservation = Extract<Observation, { caseType: 'pregnancy' }>
export type ObservationInput = { createdAt: string } & (
  | Extract<Observation, { caseType: 'general' }>
  | (Omit<PregnancyObservation, 'timeline'> & {
      calculatedLmpDate: string | null
      edd: string | null
      leaveStart: string | null
      leaveEnd: string | null
    })
)

const isoDate = new Intl.DateTimeFormat('en-CA', {
  calendar: 'iso8601',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

export function today() {
  return isoDate.format()
}

export function isCurrent(observation: ObservationInput) {
  return observation.status === 'active' || observation.status === 'monitoring'
}

export function ageOn(birthDate: string | null, date: string | null): number | null {
  if (!birthDate || !date || birthDate > date) return null
  return Number(date.slice(0, 4)) - Number(birthDate.slice(0, 4)) - Number(date.slice(5) < birthDate.slice(5))
}

export function observationDate(observation: ObservationInput, asOf: string) {
  return observation.caseType === 'pregnancy' && !isCurrent(observation) ? observation.outcomeDate : asOf
}

export function displayObservation(observation: ObservationInput, asOf: string): Observation {
  const { createdAt, ...input } = observation
  if (input.caseType === 'general') return input
  const { calculatedLmpDate, edd, leaveStart, leaveEnd, ...fields } = input
  const day = observationDate(observation, asOf)
  const gestation = calculatedLmpDate && day ? calculateGestationAt(calculatedLmpDate, day) : null
  return {
    ...fields,
    timeline: edd ? { gestation, gestationDate: gestation ? day : null, edd, leaveStart, leaveEnd } : null,
  }
}

function compareKnown<T>(left: T | null, right: T | null, compare: (a: T, b: T) => number, direction = 1) {
  if (left === null) return right === null ? 0 : 1
  if (right === null) return -1
  return direction * compare(left, right)
}

function compareText(left: string, right: string) {
  return left < right ? -1 : Number(left > right)
}

function registrationDate(observation: ObservationInput) {
  return observation.caseType === 'pregnancy' ? observation.regDate : null
}

function latestDate(observation: ObservationInput) {
  if (observation.caseType === 'general') return null
  return (!isCurrent(observation) && observation.outcomeDate) || observation.regDate
}

export function latestFirst(left: ObservationInput, right: ObservationInput) {
  return (
    compareKnown(latestDate(left), latestDate(right), compareText, -1) ||
    compareKnown(registrationDate(left), registrationDate(right), compareText, -1) ||
    compareText(right.createdAt, left.createdAt) ||
    compareText(left.id, right.id)
  )
}

export function normalize(value: string) {
  return value.normalize('NFC').toLocaleLowerCase('ru').replaceAll('\u0451', '\u0435').trim().replace(/\s+/gu, ' ')
}

export function searchTerms(search: string) {
  const normalized = normalize(search)
  return normalized ? normalized.split(' ') : []
}
