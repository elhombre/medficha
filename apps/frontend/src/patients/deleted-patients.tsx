import { Alert, Button, Group, Paper, Stack, Text } from '@mantine/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api } from '../api/client'
import { EditorDialog, errorLabel } from '../editor'
import { formatDate } from '../i18n'
import { LoadingState } from '../ui/loading-state'
import { patientName } from './patient-format'

export function DeletedPatientCards({ workspaceId, close }: { workspaceId: string; close: () => void }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const deleted = useQuery({
    queryKey: ['workspace', workspaceId, 'deleted-patients'],
    queryFn: ({ signal }) => api.deletedPatients(workspaceId, signal),
  })
  const restore = useMutation({
    mutationFn: (id: string) => api.restorePatient(workspaceId, id),
    onSuccess: () => client.invalidateQueries({ queryKey: ['workspace', workspaceId] }),
  })
  return (
    <EditorDialog title="Deleted cards" onClose={close} layout="workspace">
      <Stack gap="sm">
        {deleted.isPending && <LoadingState label={t('Deleted cards')} variant="section" />}
        {deleted.isError && (
          <Alert color="red" role="alert">
            {t(errorLabel(deleted.error, 'Unable to load data. Try again.'))}
          </Alert>
        )}
        {restore.isError && (
          <Alert color="red" role="alert">
            {t(errorLabel(restore.error))}
          </Alert>
        )}
        {deleted.data?.length === 0 && <Text c="dimmed">{t('There are no deleted cards.')}</Text>}
        {deleted.data?.map(card => (
          <Paper key={card.id} p="sm" withBorder>
            <Group justify="space-between">
              <div>
                <Text fw={600} size="sm">
                  {patientName(card)}
                </Text>
                <Text size="xs" c="dimmed">
                  {[
                    card.birthDate && formatDate(card.birthDate),
                    card.localRecordNumber && t('Record {{number}}', { number: card.localRecordNumber }),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
                <Text size="xs" c="dimmed">
                  {t('Deleted {{date}}', { date: formatDate(card.deletedAt) })}
                </Text>
              </div>
              <Button
                variant="light"
                size="compact-sm"
                loading={restore.isPending && restore.variables === card.id}
                disabled={restore.isPending}
                onClick={() => restore.mutate(card.id)}
              >
                {t('Restore')}
              </Button>
            </Group>
          </Paper>
        ))}
      </Stack>
    </EditorDialog>
  )
}
