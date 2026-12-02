import type { ReferenceEntry } from '../api/client'
import type { Observation } from '../patients/patient-format'
import { isDiagnosisDefinition } from '../references/reference-helpers'
import { obgynEvents } from './obgyn/events'
import { obgynJournal } from './obgyn/journal'
import { ObgynObservationEditor } from './obgyn/observation-forms'
import { obgynObservationView } from './obgyn/observation-view'

export const specialtyViews = {
  obgyn: {
    fetusFindingCodes: new Set(['amniotic_fluid', 'marginal_cord_insertion']),
    label: 'Obstetrics and gynecology',
    caseTypes: [
      { value: 'pregnancy', label: 'Pregnancy' },
      { value: 'general', label: 'General' },
    ],
    journal: obgynJournal,
    events: obgynEvents,
    ObservationEditor: ObgynObservationEditor,
    observation: obgynObservationView,
    diagnosisHint: (item: Observation, definitions: (ReferenceEntry['definition'] | undefined)[]) =>
      item.caseType === 'pregnancy' &&
      !item.highRisk &&
      definitions.some(definition => definition && isDiagnosisDefinition(definition) && definition.suggestHighRisk)
        ? 'Consider flagging this pregnancy as high risk.'
        : null,
  },
} as const
