const isoDate = new Intl.DateTimeFormat('en-CA', {
  calendar: 'iso8601',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

export function today() {
  return isoDate.format()
}

export function ageOn(birthDate: string | null, date: string | null): number | null {
  if (!birthDate || !date || birthDate > date) return null
  return Number(date.slice(0, 4)) - Number(birthDate.slice(0, 4)) - Number(date.slice(5) < birthDate.slice(5))
}

export function normalize(value: string) {
  return value.normalize('NFC').toLocaleLowerCase('ru').replaceAll('\u0451', '\u0435').trim().replace(/\s+/gu, ' ')
}

export function searchTerms(search: string) {
  const normalized = normalize(search)
  return normalized ? normalized.split(' ') : []
}
