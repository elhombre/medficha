import { useTranslation } from 'react-i18next'
import type { Workspace } from '../api/client'
import { number } from '../i18n'
import { specialtyViews } from '../specialties/profiles'

export function WorkspaceDetails({ workspace }: { workspace: Workspace }) {
  const { t } = useTranslation()
  const profile = specialtyViews[workspace.specialty]
  const type = profile.caseTypes.find(item => item.value === workspace.defaultCaseType)
  return (
    <dl className="workspace-data">
      <div>
        <dt>{t('Clinic')}</dt>
        <dd>
          {workspace.clinic?.name ?? t('Independent practice')}
          {workspace.clinic?.archived && ` · ${t('Archived')}`}
        </dd>
      </div>
      <div>
        <dt>{t('Specialty')}</dt>
        <dd>{t(profile.label)}</dd>
      </div>
      <div>
        <dt>{t('Default case type')}</dt>
        <dd>{type ? t(type.label) : workspace.defaultCaseType}</dd>
      </div>
      <div>
        <dt>{t('Minimum patient age')}</dt>
        <dd>{number(workspace.minimumPatientAge)}</dd>
      </div>
    </dl>
  )
}
