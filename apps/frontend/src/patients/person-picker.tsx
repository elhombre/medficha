import { Alert, Button, Group, Paper, Stack, Text, TextInput } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { useMutation, useQuery } from '@tanstack/react-query'
import { type FormEvent, type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ApiError, api, deletedCardConflict, type Person, type PersonInput, type PersonLink } from '../api/client'
import { DateField } from '../date-field'
import { EditorDialog, errorLabel, useDirty } from '../editor'
import { formatDate, number } from '../i18n'
import { LoadingState } from '../ui/loading-state'
import { patientName } from './patient-format'

export function PersonSummary({ profile }: { profile: Person }) {
  const { t } = useTranslation()
  return (
    <div>
      <Text fw={600} size="sm">
        {patientName(profile)}
      </Text>
      <Text size="xs" c="dimmed">
        {profile.birthDate ? formatDate(profile.birthDate) : t('Birth date unknown')}
      </Text>
      {profile.surnameHistory.length > 0 && (
        <Text size="xs" c="dimmed">
          {profile.surnameHistory.join(', ')}
        </Text>
      )}
    </div>
  )
}

export function useOwnPeople(workspaceId: string, search: string) {
  const [debounced] = useDebouncedValue(search.trim(), 200)
  const query = useQuery({
    queryKey: ['workspace', workspaceId, 'person-suggestions', debounced],
    queryFn: ({ signal }) => api.ownPeople(workspaceId, debounced, signal),
    enabled: debounced.length >= 2,
  })
  return debounced.length >= 2 && search.trim() === debounced ? query : null
}

export function PersonMatchForm({
  workspaceId,
  disabled,
  children,
}: {
  workspaceId: string
  disabled?: boolean
  children: (matches: Person[], match: PersonInput) => ReactNode
}) {
  const { t } = useTranslation()
  const [fields, setFields] = useState({ lastName: '', firstName: '', patronymic: '', birthDate: '' })
  useDirty(Object.values(fields).some(Boolean))
  const input: PersonInput = {
    lastName: fields.lastName.trim(),
    firstName: fields.firstName.trim(),
    patronymic: fields.patronymic.trim() || null,
    birthDate: fields.birthDate,
  }
  const ready = Boolean(input.lastName && input.firstName && input.birthDate)
  const lookup = useMutation({ mutationFn: (values: PersonInput) => api.matchPeople(workspaceId, values) })
  const lookupCurrent = JSON.stringify(lookup.variables) === JSON.stringify(input)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (ready) lookup.mutate(input)
  }

  return (
    <Stack gap="xs">
      <form onSubmit={submit}>
        <Stack gap="xs">
          {(
            [
              ['lastName', 'Last name'],
              ['firstName', 'First name'],
              ['patronymic', 'Patronymic'],
            ] as const
          ).map(([key, label]) => (
            <TextInput
              key={key}
              label={t(label)}
              maxLength={200}
              required={key !== 'patronymic'}
              value={fields[key]}
              disabled={disabled}
              onChange={({ currentTarget: { value } }) => setFields(current => ({ ...current, [key]: value }))}
            />
          ))}
          <DateField
            label={t('Date of birth')}
            required
            disabled={disabled}
            value={fields.birthDate || null}
            onChange={date => setFields(current => ({ ...current, birthDate: date ?? '' }))}
          />
          <Button type="submit" variant="default" loading={lookup.isPending} disabled={!ready || disabled}>
            {t('Find matching profiles')}
          </Button>
        </Stack>
      </form>
      {lookupCurrent && lookup.error && <Alert color="red">{t(errorLabel(lookup.error))}</Alert>}
      {lookupCurrent && lookup.isSuccess && children(lookup.data, input)}
    </Stack>
  )
}

export function PersonPicker({
  workspaceId,
  onClose,
  onSaved,
}: {
  workspaceId: string
  onClose: () => void
  onSaved: (id: string) => void | Promise<void>
}) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  useDirty(Boolean(search))
  const own = useOwnPeople(workspaceId, search)
  async function finish(id: string) {
    await onSaved(id)
    onClose()
  }
  const save = useMutation({
    mutationFn: (link: PersonLink) => api.createPatient(workspaceId, link),
    onSuccess: ({ id }) => finish(id),
  })
  const restore = useMutation({
    mutationFn: async (id: string) => {
      await api.restorePatient(workspaceId, id)
      return id
    },
    onSuccess: finish,
  })
  const busy = save.isPending || restore.isPending
  const deleted = deletedCardConflict(save.error)
  const ageError =
    save.error instanceof ApiError && save.error.data?.code === 'patient_minimum_age'
      ? save.error.data.minimumAge
      : undefined

  return (
    <EditorDialog title="Add patient" onClose={onClose}>
      <Stack gap="md">
        <TextInput
          label={t('Search your journals')}
          maxLength={200}
          type="search"
          value={search}
          disabled={busy}
          onChange={event => {
            save.reset()
            restore.reset()
            setSearch(event.currentTarget.value)
          }}
        />
        {own?.isPending && <LoadingState label={t('Search your journals')} variant="inline" />}
        {own?.error && <Alert color="red">{t(errorLabel(own.error, 'Unable to load data. Try again.'))}</Alert>}
        {own?.data?.length === 0 && (
          <Text c="dimmed" size="sm">
            {t('No matching profiles.')}
          </Text>
        )}
        {own?.data?.map(row => (
          <Paper key={row.cardId} p="sm" withBorder>
            <Stack gap="xs">
              <PersonSummary profile={row.person} />
              <Text size="xs" c="dimmed">
                {row.workspaceName}
                {row.localRecordNumber && ` · ${t('Record {{number}}', { number: row.localRecordNumber })}`}
              </Text>
              <Group>
                <Button
                  size="compact-sm"
                  variant="light"
                  disabled={busy}
                  onClick={() => save.mutate({ kind: 'existing', id: row.person.id })}
                >
                  {t('Use this profile')}
                </Button>
              </Group>
            </Stack>
          </Paper>
        ))}
        <PersonMatchForm workspaceId={workspaceId} disabled={busy}>
          {(matches, match) => (
            <Stack gap="xs">
              <Text fw={650} size="sm">
                {t('Possible matches')}
              </Text>
              {!matches.length && (
                <Text size="sm" c="dimmed">
                  {t('No matching profiles.')}
                </Text>
              )}
              {matches.map(profile => (
                <Paper key={profile.id} withBorder p="sm">
                  <Group justify="space-between">
                    <PersonSummary profile={profile} />
                    <Button
                      size="compact-sm"
                      variant="light"
                      disabled={busy}
                      onClick={() => save.mutate({ kind: 'existing', id: profile.id, match })}
                    >
                      {t('Use this profile')}
                    </Button>
                  </Group>
                </Paper>
              ))}
              <Button disabled={busy} onClick={() => save.mutate({ kind: 'new', person: match })}>
                {t('Create a new person')}
              </Button>
            </Stack>
          )}
        </PersonMatchForm>
        {deleted ? (
          <Alert color="orange" role="status">
            <Stack gap="sm">
              <Text size="sm">{t('This patient has a deleted card in this journal.')}</Text>
              <Button
                variant="light"
                size="compact-sm"
                loading={restore.isPending}
                onClick={() => restore.mutate(deleted.cardId)}
              >
                {t('Restore card')}
              </Button>
            </Stack>
          </Alert>
        ) : (
          save.error && (
            <Alert color="red" role="alert">
              {ageError === undefined
                ? t(errorLabel(save.error))
                : t('The patient must be at least {{age}} years old to create a card.', { age: number(ageError) })}
            </Alert>
          )
        )}
        {restore.error && (
          <Alert color="red" role="alert">
            {t(errorLabel(restore.error))}
          </Alert>
        )}
        <Button variant="default" disabled={busy} onClick={onClose}>
          {t('Cancel')}
        </Button>
      </Stack>
    </EditorDialog>
  )
}
