import i18next from 'i18next'
import { initReactI18next } from 'react-i18next'
import en from './en.json'
import ru from './ru.json'

export const languages = ['en', 'ru'] as const
export type Language = (typeof languages)[number]

const preferenceKey = 'medficha.language'
const supported = (value: string | null): value is Language => value === 'en' || value === 'ru'

function initialLanguage(): Language {
  try {
    const saved = localStorage.getItem(preferenceKey)
    if (supported(saved)) return saved
  } catch {
    // Language remains usable in browsers that restrict storage.
  }
  return navigator.languages.map(value => value.toLowerCase().split('-')[0]).find(supported) ?? 'en'
}

export async function initializeLanguage() {
  const syncDocument = (language: string) => {
    document.documentElement.lang = language
    document.title = i18next.t('MedFicha')
  }
  i18next.on('languageChanged', syncDocument)
  await i18next.use(initReactI18next).init({
    resources: { en: { translation: en }, ru: { translation: ru } },
    lng: initialLanguage(),
    fallbackLng: 'en',
    supportedLngs: languages,
    keySeparator: false,
    nsSeparator: false,
    interpolation: { escapeValue: false },
  })
  syncDocument(i18next.language)
}

export function chooseLanguage(language: Language) {
  try {
    localStorage.setItem(preferenceKey, language)
  } catch {
    // Apply the preference for the current session.
  }
  return i18next.changeLanguage(language)
}

export function number(value: number) {
  return new Intl.NumberFormat(i18next.language).format(value)
}

export function formatDate(value: string, dateStyle: 'medium' | 'short' = 'medium') {
  return new Intl.DateTimeFormat(i18next.language, { dateStyle, timeZone: 'UTC' }).format(new Date(value))
}

export function formatTime(value: string) {
  return new Intl.DateTimeFormat(i18next.language, {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(new Date(`2000-01-01T${value.length === 5 ? `${value}:00` : value}Z`))
}
