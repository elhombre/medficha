import type { ClinicalFinding } from '../../../patients/clinical-finding-contract.js'

const legacyKinds: Readonly<Record<string, ClinicalFinding['kind']>> = {
  preeclampsia_risk: 'risk',
  papp_risk: 'risk',
  oncocytology: 'result',
  uterine_scar: 'history',
  ivf: 'history',
  rh_negative: 'finding',
  oncology: 'finding',
  cardio: 'finding',
  amniotic_fluid: 'result',
  marginal_cord_insertion: 'finding',
}

export function obgynFindingKind(code: string): ClinicalFinding['kind'] {
  if (code === 'other') return 'note'
  return Object.hasOwn(legacyKinds, code) ? legacyKinds[code] : 'diagnosis'
}
