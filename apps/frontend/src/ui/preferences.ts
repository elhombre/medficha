import { useSyncExternalStore } from 'react'
import { type AccentPalette, defaultAccentPalette, isAccentPalette } from './palettes'

const autoHideFiltersKey = 'medficha.autoHideFilters'
const fieldHelpTextKey = 'medficha.fieldHelpText'
const textScaleKey = 'medficha.textScale'
const accentPaletteKey = 'medficha.accentColor'
const listeners = new Set<() => void>()

export const textScales = [100, 125, 150] as const
export type TextScale = (typeof textScales)[number]

function isTextScale(value: number): value is TextScale {
  return value === 100 || value === 125 || value === 150
}

function readAutoHideFilters(): boolean {
  try {
    const raw = localStorage.getItem(autoHideFiltersKey)
    if (raw === 'false') return false
    if (raw === 'true') return true
  } catch {
    // Fall back to default when storage is unavailable.
  }
  return true
}

function readTextScale(): TextScale {
  try {
    const parsed = Number(localStorage.getItem(textScaleKey))
    if (isTextScale(parsed)) return parsed
  } catch {
    // Fall back to default when storage is unavailable.
  }
  return 100
}

function readAccentPalette(): AccentPalette {
  try {
    const raw = localStorage.getItem(accentPaletteKey)
    if (isAccentPalette(raw)) return raw
  } catch {
    // Fall back to default when storage is unavailable.
  }
  return defaultAccentPalette
}

function applyTextScale(scale: TextScale) {
  document.documentElement.dataset.textScale = String(scale)
  document.documentElement.style.setProperty('--text-scale', String(scale / 100))
}

function applyAccentPalette(accent: AccentPalette) {
  document.documentElement.dataset.accent = accent
}

export function initializePreferences() {
  applyTextScale(readTextScale())
  applyAccentPalette(readAccentPalette())
}

export function setAutoHideFilters(enabled: boolean) {
  try {
    localStorage.setItem(autoHideFiltersKey, String(enabled))
  } catch {
    // Keep preference active for the current session even if storage fails.
  }
  for (const listener of listeners) listener()
}

export function setTextScale(scale: TextScale) {
  try {
    localStorage.setItem(textScaleKey, String(scale))
  } catch {
    // Keep preference active for the current session even if storage fails.
  }
  applyTextScale(scale)
  for (const listener of listeners) listener()
}

export function setAccentPalette(accent: AccentPalette) {
  try {
    localStorage.setItem(accentPaletteKey, accent)
  } catch {
    // Keep preference active for the current session even if storage fails.
  }
  applyAccentPalette(accent)
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key === autoHideFiltersKey || event.key === fieldHelpTextKey) {
      listener()
    } else if (event.key === textScaleKey) {
      applyTextScale(readTextScale())
      listener()
    } else if (event.key === accentPaletteKey) {
      applyAccentPalette(readAccentPalette())
      listener()
    }
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

export function useAutoHideFilters(): [boolean, (enabled: boolean) => void] {
  const enabled = useSyncExternalStore(subscribe, readAutoHideFilters, () => true)
  return [enabled, setAutoHideFilters]
}

function readFieldHelpText() {
  try {
    return localStorage.getItem(fieldHelpTextKey) === 'true'
  } catch {
    return false
  }
}

export function useFieldHelpText(): [boolean, (enabled: boolean) => void] {
  return [useSyncExternalStore(subscribe, readFieldHelpText, () => false), setFieldHelpText]
}

function setFieldHelpText(expanded: boolean) {
  try {
    localStorage.setItem(fieldHelpTextKey, String(expanded))
  } catch {
    // Use the default when storage is unavailable.
  }
  for (const listener of listeners) listener()
}

export function useTextScale(): [TextScale, (scale: TextScale) => void] {
  const scale = useSyncExternalStore<TextScale>(subscribe, readTextScale, () => 100)
  return [scale, setTextScale]
}

export function useAccentPalette(): [AccentPalette, (accent: AccentPalette) => void] {
  const accent = useSyncExternalStore<AccentPalette>(subscribe, readAccentPalette, () => defaultAccentPalette)
  return [accent, setAccentPalette]
}
