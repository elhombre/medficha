import { and, or, type SQL, type SQLWrapper, sql } from 'drizzle-orm'
import { patientCard, person } from '../db/schema.js'
import { searchTerms } from './patient-display.js'

const normalized = (column: SQLWrapper | SQL) => sql`replace(lower(coalesce(${column}, '')), '\u0451', '\u0435')`

const arrayContains = (column: SQLWrapper | SQL, term: string) =>
  sql`exists (select 1 from unnest(${column}) as _item where strpos(replace(lower(_item), '\u0451', '\u0435'), ${term}) > 0)`

export function personSearchSql(search: string): SQL | undefined {
  const terms = searchTerms(search)
  if (!terms.length) return undefined
  return and(
    ...terms.map(term =>
      or(
        sql`strpos(${normalized(person.lastName)}, ${term}) > 0`,
        sql`strpos(${normalized(person.firstName)}, ${term}) > 0`,
        sql`strpos(${normalized(person.patronymic)}, ${term}) > 0`,
        arrayContains(person.surnameHistory, term),
      ),
    ),
  )
}

export function patientSearchSql(search: string): SQL | undefined {
  const terms = searchTerms(search)
  if (!terms.length) return undefined
  return and(
    ...terms.map(term =>
      or(
        sql`strpos(${normalized(sql.raw('per.last_name'))}, ${term}) > 0`,
        sql`strpos(${normalized(sql.raw('per.first_name'))}, ${term}) > 0`,
        sql`strpos(${normalized(sql.raw('per.patronymic'))}, ${term}) > 0`,
        arrayContains(sql.raw('per.surname_history'), term),
        sql`strpos(${normalized(sql.raw('card.local_record_number'))}, ${term}) > 0`,
        arrayContains(sql.raw('card.tags'), term),
      ),
    ),
  )
}

export function ownPersonSearchSql(search: string): SQL | undefined {
  const terms = searchTerms(search)
  if (!terms.length) return undefined
  return and(
    ...terms.map(term =>
      or(
        sql`strpos(${normalized(person.lastName)}, ${term}) > 0`,
        sql`strpos(${normalized(person.firstName)}, ${term}) > 0`,
        sql`strpos(${normalized(person.patronymic)}, ${term}) > 0`,
        arrayContains(person.surnameHistory, term),
      ),
    ),
  )
}

export const personNameOrder = [
  sql`${person.lastName} collate "ru-x-icu" asc nulls last`,
  sql`${person.firstName} collate "ru-x-icu" asc nulls last`,
  sql`${person.patronymic} collate "ru-x-icu" asc nulls last`,
]

export { patientCard }
