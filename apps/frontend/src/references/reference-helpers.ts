import { useQuery } from '@tanstack/react-query'
import { api, type ReferenceEntry } from '../api/client'
import { number } from '../i18n'
import type { Diagnosis } from '../patients/patient-format'

export const referencesKey = ['references'] as const

export function useReferences() {
  return useQuery({
    queryKey: referencesKey,
    queryFn: ({ signal }) => api.references(undefined, signal),
    staleTime: 60_000,
  })
}

export const schoolLessonCodes = [
  'school_lesson_1',
  'school_lesson_2',
  'school_lesson_3',
  'school_lesson_4',
  'school_lesson_5',
] as const

export function isSchoolLessonCode(code: string) {
  return (schoolLessonCodes as readonly string[]).includes(code)
}

export type DiagnosisDefinition = Extract<NonNullable<ReferenceEntry['definition']>, { param: string }>
export type EventTypeDefinition = Extract<NonNullable<ReferenceEntry['definition']>, { programWeeks?: string }>

export function isDiagnosisDefinition(def: ReferenceEntry['definition']): def is DiagnosisDefinition {
  return Boolean(def && 'param' in def)
}

export function isEventTypeDefinition(def: ReferenceEntry['definition']): def is EventTypeDefinition {
  return Boolean(def && !('param' in def))
}

export function localizedLabel(labels: { en: string; ru: string }, language: string) {
  return language.startsWith('ru') ? labels.ru : labels.en
}

export function formatDiagnosis(diagnosis: Diagnosis, entry: ReferenceEntry | undefined, language: string) {
  const label = entry ? localizedLabel(entry.labels, language) : diagnosis.code
  const def = entry && isDiagnosisDefinition(entry.definition) ? entry.definition : null
  if (def?.param === 'ratio' || diagnosis.denominator !== undefined) {
    return diagnosis.denominator !== undefined ? `${label} (1:${number(diagnosis.denominator)})` : label
  }
  if (def?.param === 'enum' || diagnosis.value !== undefined) {
    if (!diagnosis.value || diagnosis.value === 'unspecified') return label
    const option = def?.options?.find(item => item.value === diagnosis.value)
    return `${label} (${option ? localizedLabel(option.labels, language) : diagnosis.value})`
  }
  if (def?.param === 'text' || diagnosis.text !== undefined) {
    return diagnosis.text ? `${label} (${diagnosis.text})` : label
  }
  return label
}
