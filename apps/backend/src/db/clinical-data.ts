export const generalStatuses = ['monitoring', 'no_followup'] as const
export const eventStatuses = ['target', 'scheduled', 'completed', 'no_show', 'canceled'] as const

export const eventSources = ['manual', 'system'] as const

export const rhFactors = ['positive', 'negative'] as const
export const referenceFindingKinds = ['diagnosis', 'risk', 'result', 'history', 'finding'] as const
export const clinicalFindingKinds = [...referenceFindingKinds, 'note'] as const
