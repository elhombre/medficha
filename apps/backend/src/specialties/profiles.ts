import type { referenceEntrySpecialty } from '../db/schema.js'
import {
  obgynEventDefinition,
  obgynEventOrder,
  obgynEventTargetCovered,
  obgynEventUniqueKey,
} from './obgyn/event-policy.js'
import { recordObgynDelivery, saveObgynObservation, validateObgynFetusFindings } from './obgyn/observation-write.js'
import { readObgynObservations } from './obgyn/patient-card.js'
import {
  obgynListColumns,
  obgynListCriteria,
  obgynListObservation,
  obgynListSort,
  obgynRepresentativeCases,
} from './obgyn/patient-list.js'

export const specialtyProfiles = {
  obgyn: {
    caseTypes: ['general', 'pregnancy'],
    saveObservation: saveObgynObservation,
    recordDelivery: recordObgynDelivery,
    validateFetusFindings: validateObgynFetusFindings,
    eventUniqueKey: obgynEventUniqueKey,
    eventOrder: obgynEventOrder,
    eventTargetCovered: obgynEventTargetCovered,
    eventDefinition: obgynEventDefinition,
    referenceOptions: (options: (typeof referenceEntrySpecialty.$inferSelect)['options']) => options,
    listCriteria: obgynListCriteria,
    listSort: obgynListSort,
    representativeCases: obgynRepresentativeCases,
    listColumns: obgynListColumns,
    listObservation: obgynListObservation,
    readObservations: readObgynObservations,
  },
} as const
