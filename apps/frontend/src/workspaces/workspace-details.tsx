import { useTranslation } from 'react-i18next'
import type { Workspace } from '../api/client'
import { number } from '../i18n'

export function WorkspaceDetails({ workspace }: { workspace: Workspace }) {
  const { t } = useTranslation()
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
        <dd>{t('Obstetrics and gynecology')}</dd>
      </div>
      <div>
        <dt>{t('Default case type')}</dt>
        <dd>{t(workspace.defaultCaseType === 'pregnancy' ? 'Pregnancy' : 'General')}</dd>
      </div>
      <div>
        <dt>{t('Minimum patient age')}</dt>
        <dd>{number(workspace.minimumPatientAge)}</dd>
      </div>
    </dl>
  )
}
