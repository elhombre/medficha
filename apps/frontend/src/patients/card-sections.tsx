import { Group, Paper, Stack, Text, Title } from '@mantine/core'
import { Pencil } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDate } from '../i18n'
import { IconAction, iconStroke } from '../ui/icon-action'

export function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  const { t } = useTranslation()
  return (
    <div className={wide ? 'patient-field-wide' : undefined}>
      <Text component="dt" size="xs" c="dimmed">
        {t(label)}
      </Text>
      <Text component="dd" size="sm" m={0}>
        {children ?? t('Unknown')}
      </Text>
    </div>
  )
}

export function Section({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  const { t } = useTranslation()
  return (
    <Paper component="section" p="md" radius="md" withBorder>
      <Stack gap="sm">
        <Group justify="space-between" align="center" wrap="nowrap">
          <Title order={4}>{t(title)}</Title>
          {actions}
        </Group>
        {children}
      </Stack>
    </Paper>
  )
}

export function DateField({ label, value, warning }: { label: string; value?: string | null; warning?: ReactNode }) {
  const date = value ? <time dateTime={value}>{formatDate(value)}</time> : null
  return (
    <Field label={label}>
      {warning ? (
        <>
          {date}
          <div>{warning}</div>
        </>
      ) : (
        date
      )}
    </Field>
  )
}

export function EditButton({ edit, label = 'Edit' }: { edit: () => void; label?: string }) {
  const { t } = useTranslation()
  return (
    <IconAction label={t(label)} variant="subtle" color="gray" size={32} onClick={edit}>
      <Pencil size={16} strokeWidth={iconStroke} aria-hidden="true" />
    </IconAction>
  )
}
