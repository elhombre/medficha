import { Alert, Button, Checkbox, Group, NativeSelect, Paper, Stack, Text, TextInput } from '@mantine/core'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, type Clinic, type Workspace } from '../api/client'
import { EditorDialog, EditorForm, nullable, value } from '../editor'
import { specialtyViews } from '../specialties/profiles'
import { FieldHelp } from '../ui/field-help'
import { IconAction, iconStroke } from '../ui/icon-action'
import { IntegerInput } from '../ui/integer-input'
import { LoadingState } from '../ui/loading-state'

const clinicsKey = ['clinics'] as const
const clinicQuery = { queryKey: clinicsKey, queryFn: ({ signal }: { signal: AbortSignal }) => api.clinics(signal) }

export function WorkspaceForm({
  workspace,
  save,
  close,
}: {
  workspace?: Workspace
  save: (workspace: Workspace) => void
  close: () => void
}) {
  const { t } = useTranslation()
  const specialties = Object.keys(specialtyViews) as Workspace['specialty'][]
  const [specialty, setSpecialty] = useState(workspace?.specialty ?? specialties[0])
  const profile = specialtyViews[specialty]
  const caseType = profile.caseTypes.find(item => item.value === workspace?.defaultCaseType) ?? profile.caseTypes[0]
  const clinics = useQuery(clinicQuery)
  const options = (clinics.data ?? []).filter(item => !item.archived || item.id === workspace?.clinic?.id)
  if (workspace?.clinic && !options.some(item => item.id === workspace.clinic?.id)) options.push(workspace.clinic)

  return (
    <Paper withBorder p="lg" radius="md" className="workspace-form">
      <EditorForm
        onCancel={close}
        onSaved={save}
        button={workspace ? 'Save' : 'Create journal'}
        requireChanges={Boolean(workspace)}
        ready={!clinics.isPending}
        saveDisabled={clinics.isPending}
        save={async fields => {
          const values = {
            name: value(fields, 'name'),
            clinicId: nullable(fields, 'clinicId'),
            specialty,
            defaultCaseType: value(fields, 'defaultCaseType') as Workspace['defaultCaseType'],
            minimumPatientAge: Number(value(fields, 'minimumPatientAge')),
          }
          return workspace ? api.editWorkspace(workspace.id, values) : api.createWorkspace(values)
        }}
      >
        <TextInput name="name" label={t('Journal name')} defaultValue={workspace?.name} maxLength={200} required />
        <NativeSelect
          label={t('Specialty')}
          value={specialty}
          onChange={event => setSpecialty(event.currentTarget.value as Workspace['specialty'])}
          data={specialties.map(value => ({ value, label: t(specialtyViews[value].label) }))}
        />
        {clinics.error && (
          <Alert color="red" role="alert">
            <Group justify="space-between">
              <Text size="sm">{t('Unable to load clinics.')}</Text>
              <Button size="compact-sm" variant="subtle" onClick={() => void clinics.refetch()}>
                {t('Retry')}
              </Button>
            </Group>
          </Alert>
        )}
        {!clinics.isPending && (
          <NativeSelect
            name="clinicId"
            label={t('Clinic')}
            defaultValue={workspace?.clinic?.id ?? ''}
            data={[
              { value: '', label: t('Independent practice') },
              ...options.map(item => ({
                value: item.id,
                label: item.archived ? `${item.name} · ${t('Archived')}` : item.name,
              })),
            ]}
          />
        )}
        <NativeSelect
          key={specialty}
          name="defaultCaseType"
          label={t('Default case type')}
          defaultValue={caseType.value}
          data={profile.caseTypes.map(option => ({ value: option.value, label: t(option.label) }))}
        />
        <IntegerInput
          name="minimumPatientAge"
          label={t('Minimum patient age')}
          description={
            <FieldHelp label={t('Minimum patient age')}>
              {t('Age in full years when adding a patient to this journal.')}
            </FieldHelp>
          }
          defaultValue={workspace?.minimumPatientAge ?? 0}
          min={0}
          max={2147483647}
          required
        />
      </EditorForm>
    </Paper>
  )
}

export function ClinicDirectory({ admin }: { admin: boolean }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const clinics = useQuery(clinicQuery)
  const [editing, setEditing] = useState<Clinic | 'new' | null>(null)
  const existing = editing === 'new' ? null : editing

  return (
    <Stack gap="sm">
      {admin && (
        <Group justify="flex-end">
          <IconAction label={t('Add clinic')} variant="filled" size={36} onClick={() => setEditing('new')}>
            <Plus size={18} strokeWidth={iconStroke} aria-hidden="true" />
          </IconAction>
        </Group>
      )}
      {clinics.isPending && <LoadingState label={t('Loading clinics')} variant="page" />}
      {clinics.error && (
        <Alert color="red" role="alert">
          <Group justify="space-between">
            <Text>{t('Unable to load clinics.')}</Text>
            <Button variant="subtle" onClick={() => void clinics.refetch()}>
              {t('Retry')}
            </Button>
          </Group>
        </Alert>
      )}
      {clinics.isSuccess && !clinics.data.length && <Text c="dimmed">{t('No clinics in the directory.')}</Text>}
      {clinics.data?.map(item => (
        <Paper withBorder p="md" radius="md" key={item.id}>
          <Group justify="space-between" wrap="nowrap" className="clinic-row">
            <div>
              <Text fw={600}>{item.name}</Text>
              {item.archived && (
                <Text c="dimmed" size="sm">
                  {t('Archived')}
                </Text>
              )}
            </div>
            {admin && (
              <IconAction
                label={t('Edit clinic {{name}}', { name: item.name })}
                variant="subtle"
                color="gray"
                onClick={() => setEditing(item)}
              >
                <Pencil size={17} strokeWidth={iconStroke} aria-hidden="true" />
              </IconAction>
            )}
          </Group>
        </Paper>
      ))}
      {editing && (
        <EditorDialog title={existing ? 'Edit clinic' : 'Add clinic'} onClose={() => setEditing(null)}>
          <EditorForm
            onCancel={() => setEditing(null)}
            requireChanges={Boolean(existing)}
            save={async fields => {
              const name = value(fields, 'name')
              if (existing) await api.editClinic(existing.id, { name, archived: fields.has('archived') })
              else await api.createClinic(name)
              await Promise.all([
                client.invalidateQueries({ queryKey: clinicsKey }),
                client.invalidateQueries({ queryKey: ['workspaces'] }),
                client.invalidateQueries({ queryKey: ['workspace'] }),
              ])
            }}
          >
            <TextInput name="name" label={t('Clinic name')} defaultValue={existing?.name} maxLength={200} required />
            {existing && (
              <Checkbox
                name="archived"
                label={t('Archive clinic')}
                description={t('Existing journals keep their link. New links are unavailable while archived.')}
                defaultChecked={existing.archived}
              />
            )}
          </EditorForm>
        </EditorDialog>
      )}
    </Stack>
  )
}
