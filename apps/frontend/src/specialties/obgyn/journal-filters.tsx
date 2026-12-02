import { Select, Switch } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import type { PatientListProfileFilters } from '../../api/client'
import { DateField } from '../../date-field'
import { formatDate } from '../../i18n'
import type { ProfileFilterControls, ProfileFilterProps } from '../../patients/patient-list-options'
import { localizedLabel, useReferences } from '../../references/reference-helpers'

function valid({ leaveStartFrom, leaveStartTo }: PatientListProfileFilters) {
  return !leaveStartFrom || !leaveStartTo || leaveStartFrom <= leaveStartTo
}

function DiagnosisFilter({ workspaceId, mobile, filters, onFiltersChange, onFocusResults }: ProfileFilterProps) {
  const { t, i18n } = useTranslation()
  const references = useReferences(workspaceId)
  const collator = new Intl.Collator(i18n.language)
  const options = (references.data ?? [])
    .filter(entry => entry.catalog === 'diagnosis')
    .map(entry => ({ value: entry.code, label: localizedLabel(entry.labels, i18n.language) }))
    .sort((left, right) => collator.compare(left.label, right.label))
  return (
    <Select
      label={t('Diagnosis filter')}
      placeholder={t('All diagnoses')}
      searchable
      clearable
      comboboxProps={{ width: mobile ? 'target' : 'max-content', position: 'bottom-start' }}
      classNames={{ dropdown: 'patient-diagnosis-dropdown' }}
      clearButtonProps={{ 'aria-label': t('Clear diagnosis filter') }}
      nothingFoundMessage={t('No matching diagnoses')}
      value={filters.diagnosisCode ?? null}
      onChange={code => {
        onFiltersChange({ ...filters, diagnosisCode: code ?? undefined })
        onFocusResults()
      }}
      data={[...options, { value: 'other', label: t('Other') }]}
    />
  )
}

function Fields(props: ProfileFilterProps) {
  const { filters, onFiltersChange, onFocusResults } = props
  const { t } = useTranslation()
  return (
    <>
      <DiagnosisFilter {...props} />
      <DateField
        label={t('Leave start from')}
        value={filters.leaveStartFrom ?? null}
        onChange={date => onFiltersChange({ ...filters, leaveStartFrom: date ?? undefined })}
      />
      <DateField
        label={t('Leave start through')}
        value={filters.leaveStartTo ?? null}
        onChange={date => onFiltersChange({ ...filters, leaveStartTo: date ?? undefined })}
        error={valid(filters) ? undefined : t('End date must be on or after the start date.')}
      />
      <Switch
        label={t('Multiple pregnancy')}
        checked={filters.multiplePregnancy === 'true'}
        onChange={event => {
          onFiltersChange({ ...filters, multiplePregnancy: event.currentTarget.checked ? 'true' : undefined })
          onFocusResults()
        }}
        className="patient-additional-switch"
      />
    </>
  )
}

function Summary({
  workspaceId,
  filters: { leaveStartFrom, leaveStartTo, diagnosisCode, multiplePregnancy },
}: {
  workspaceId: string
  filters: PatientListProfileFilters
}) {
  const { t, i18n } = useTranslation()
  const references = useReferences(workspaceId)
  const entry = (references.data ?? []).find(item => item.catalog === 'diagnosis' && item.code === diagnosisCode)
  const diagnosis =
    diagnosisCode === 'other' ? t('Other') : entry ? localizedLabel(entry.labels, i18n.language) : diagnosisCode
  return [
    diagnosis,
    leaveStartSummary({ leaveStartFrom, leaveStartTo }, t),
    multiplePregnancy === 'true' ? t('Multiple pregnancy') : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

function leaveStartSummary(
  { leaveStartFrom, leaveStartTo }: PatientListProfileFilters,
  t: ReturnType<typeof useTranslation>['t'],
) {
  if (leaveStartFrom && leaveStartTo) {
    return t('Leave start {{from}} – {{to}}', { from: formatDate(leaveStartFrom), to: formatDate(leaveStartTo) })
  }
  if (leaveStartFrom) return t('Leave start from {{date}}', { date: formatDate(leaveStartFrom) })
  if (leaveStartTo) return t('Leave start through {{date}}', { date: formatDate(leaveStartTo) })
  return null
}

export const obgynJournalFilters: ProfileFilterControls = { Fields, Summary, valid }
export const gynecologyJournalFilters: ProfileFilterControls = { Fields: DiagnosisFilter, Summary, valid }
