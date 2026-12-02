import { Badge } from '@mantine/core'
import type { ReactNode } from 'react'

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
