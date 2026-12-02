import { and, eq, gt } from 'drizzle-orm'
import type { Transaction } from '../../db/database.js'
import { caseFinding } from '../../db/schema.js'
import { badRequest, notFound } from '../../http-error.js'
import type { DiagnosisItem } from '../../patients/clinical-finding-contract.js'
import type { ObservationWrite, PregnancyDeliveryWrite } from '../../patients/patient-write-contract.js'
import { obgynFetusFindingCodes } from './clinical-data.js'
import { savePregnancy } from './pregnancy-write.js'
import { pregnancyCase } from './schema.js'

export async function saveObgynObservation(tx: Transaction, id: string, input: ObservationWrite) {
  if (input.caseType !== 'pregnancy') return
  const { caseType, reason, tags, ...pregnancy } = input
  if (pregnancy.chorionCount !== null && pregnancy.chorionCount > pregnancy.fetusCount) {
    throw badRequest({ code: 'chorion_count', message: 'Chorion count cannot exceed fetus count.' })
  }
  if ((pregnancy.twinType || pregnancy.conjoinedTwins) && pregnancy.fetusCount !== 2) {
    throw badRequest('Twin details require two fetuses.')
  }
  if (pregnancy.conjoinedTwins && pregnancy.twinType && pregnancy.twinType !== 'mcma') {
    throw badRequest('Conjoined twins require a monochorionic monoamniotic pregnancy.')
  }
  if (pregnancy.deliveryDate !== undefined && pregnancy.status !== 'delivered') {
    throw badRequest('A delivery date requires delivered status.')
  }
  const [finding] = await tx
    .select({ id: caseFinding.id })
    .from(caseFinding)
    .where(and(eq(caseFinding.caseId, id), gt(caseFinding.fetusNumber, pregnancy.fetusCount)))
    .limit(1)
  if (finding) throw badRequest('Update findings for the removed fetuses before changing fetus count.')
  await savePregnancy(tx, id, pregnancy)
}

export async function validateObgynFetusFindings(
  tx: Transaction,
  observation: { id: string; caseType: string },
  findings: DiagnosisItem[],
) {
  if (
    observation.caseType !== 'pregnancy' &&
    findings.some(item => obgynFetusFindingCodes.some(code => code === item.code))
  ) {
    throw badRequest('This clinical finding belongs to a pregnancy.')
  }
  const scoped = findings.filter(item => item.fetusNumber !== undefined)
  if (!scoped.length) return
  if (
    observation.caseType !== 'pregnancy' ||
    scoped.some(item => !obgynFetusFindingCodes.some(code => code === item.code))
  ) {
    throw badRequest('A fetus can only be selected for supported pregnancy findings.')
  }
  const [pregnancy] = await tx
    .select({ fetusCount: pregnancyCase.fetusCount })
    .from(pregnancyCase)
    .where(eq(pregnancyCase.caseId, observation.id))
  if (!pregnancy || scoped.some(item => (item.fetusNumber ?? 0) > pregnancy.fetusCount)) {
    throw badRequest('This fetus is unavailable in the pregnancy.')
  }
}

export async function recordObgynDelivery(
  tx: Transaction,
  observation: { id: string; caseType: string },
  outcome: PregnancyDeliveryWrite,
) {
  if (observation.caseType !== 'pregnancy') throw notFound('This pregnancy is unavailable.')
  await savePregnancy(tx, observation.id, { status: 'delivered', outcomeDate: null, deliveryOutcome: outcome })
}
