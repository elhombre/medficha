import { Badge } from '@mantine/core'
import { TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

export function ClinicalStatus({
  children,
  tone = 'info',
}: {
  children: ReactNode
  tone?: 'info' | 'warning' | 'risk' | 'active'
}) {
  const colors = { info: 'gray', warning: 'orange', risk: 'red', active: 'medical' } as const
  return (
    <Badge component="span" variant="light" size="sm" color={colors[tone]} className="clinical-status">
      {children}
    </Badge>
  )
}

export function OutcomeWarning() {
  const { t } = useTranslation()
  return (
    <ClinicalStatus tone="warning">
      <TriangleAlert size={13} aria-hidden="true" /> {t('Follow up on outcome')}
    </ClinicalStatus>
  )
}
