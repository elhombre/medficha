import { and, asc, eq, inArray } from 'drizzle-orm'
import type { Transaction } from '../db/database.js'
import { caseFinding, caseFindingDetail, referenceEntry } from '../db/schema.js'
import type { ClinicalFinding } from './clinical-finding-contract.js'

export async function readClinicalFindings(tx: Transaction, caseIds: string[]) {
  const byCase = new Map<string, ClinicalFinding[]>()
  if (!caseIds.length) return byCase
  const rows = await tx
    .select({
      caseId: caseFinding.caseId,
      code: caseFinding.code,
      kind: caseFinding.kind,
      note: caseFinding.note,
      fetusNumber: caseFinding.fetusNumber,
      value: caseFindingDetail.value,
      denominator: caseFindingDetail.denominator,
      text: caseFindingDetail.text,
      labels: referenceEntry.labels,
      definition: referenceEntry.definition,
    })
    .from(caseFinding)
    .leftJoin(caseFindingDetail, eq(caseFindingDetail.findingId, caseFinding.id))
    .leftJoin(referenceEntry, and(eq(referenceEntry.catalog, 'diagnosis'), eq(referenceEntry.code, caseFinding.code)))
    .where(inArray(caseFinding.caseId, caseIds))
    .orderBy(asc(caseFinding.caseId), asc(caseFinding.position))
  for (const { caseId, code, kind, note, fetusNumber, value, denominator, text, labels, definition } of rows) {
    const entry = {
      code,
      kind,
      ...(fetusNumber === null ? {} : { fetusNumber }),
      ...(value === null ? {} : { value }),
      ...(denominator === null ? {} : { denominator }),
      ...(note === null && text === null ? {} : { text: note ?? text ?? undefined }),
      ...(labels ? { reference: { labels, definition: definition && 'param' in definition ? definition : null } } : {}),
    }
    const group = byCase.get(caseId)
    if (group) group.push(entry)
    else byCase.set(caseId, [entry])
  }
  return byCase
}

export async function replaceClinicalFindings(tx: Transaction, caseId: string, entries: ClinicalFinding[]) {
  await tx.delete(caseFinding).where(eq(caseFinding.caseId, caseId))
  if (!entries.length) return

  const inserted = await tx
    .insert(caseFinding)
    .values(
      entries.map(({ code, kind, text, fetusNumber }, position) => ({
        caseId,
        position,
        code,
        kind,
        fetusNumber,
        note: kind === 'note' ? text : null,
      })),
    )
    .returning({ id: caseFinding.id, position: caseFinding.position })
  const details = inserted.flatMap(({ id, position }) => {
    const { value, denominator, text, kind } = entries[position]
    const detailText = kind === 'note' ? undefined : text
    if (value === undefined && denominator === undefined && detailText === undefined) return []
    return [{ findingId: id, value, denominator, text: detailText }]
  })
  if (details.length) await tx.insert(caseFindingDetail).values(details)
}
