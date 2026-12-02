import type { ComponentType } from 'react'
import type { PatientListProfileFilters } from '../api/client'

export type PatientListDisplayOptions = Partial<Record<string, boolean>>

export type ProfileFilterProps = {
  workspaceId: string
  mobile: boolean
  filters: PatientListProfileFilters
  onFiltersChange: (filters: PatientListProfileFilters) => void
  onFocusResults: () => void
}

export type ProfileFilterControls = {
  Fields: ComponentType<ProfileFilterProps>
  Summary: ComponentType<{ workspaceId: string; filters: PatientListProfileFilters }>
  valid: (filters: PatientListProfileFilters) => boolean
}

function displayOptionsKey(workspaceId: string) {
  return `medficha.patientListDisplay.${workspaceId}`
}

export function readPatientListDisplayOptions(workspaceId: string): PatientListDisplayOptions {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(displayOptionsKey(workspaceId)) ?? '{}')
    if (stored && typeof stored === 'object') {
      return Object.fromEntries(Object.entries(stored).filter(([, value]) => typeof value === 'boolean'))
    }
  } catch {
    // Fall back to profile defaults when storage is unavailable or invalid.
  }
  return {}
}

export function savePatientListDisplayOptions(workspaceId: string, options: PatientListDisplayOptions) {
  try {
    localStorage.setItem(displayOptionsKey(workspaceId), JSON.stringify(options))
  } catch {
    // Keep the preference active for the current session.
  }
}
