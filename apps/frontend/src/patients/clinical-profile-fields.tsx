import { NativeSelect, Stack, Title } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import type { PatientDetail } from '../api/client'

export type RhFactor = PatientDetail['clinical']['rhFactor']
export const rhFactorLabel = (value: RhFactor) =>
  value === 'positive' ? 'Rh positive' : value === 'negative' ? 'Rh negative' : 'Unknown'

export function ClinicalProfileFields({
  rhFactor,
  readOnly,
  error,
}: {
  rhFactor: RhFactor
  readOnly?: boolean
  error?: string
}) {
  const { t } = useTranslation()
  return (
    <Stack gap="sm" component="section" aria-label={t('Clinical information')}>
      <Title order={3} size="h5">
        {t('Clinical information')}
      </Title>
      <NativeSelect
        name="rhFactor"
        label={t('Rh factor')}
        defaultValue={rhFactor ?? ''}
        disabled={readOnly}
        error={error}
        data={[
          { value: '', label: t('Unknown') },
          { value: 'positive', label: t('Rh positive') },
          { value: 'negative', label: t('Rh negative') },
        ]}
      />
    </Stack>
  )
}
