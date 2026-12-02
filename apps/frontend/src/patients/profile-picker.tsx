import { Alert, Button, Group, Paper, Stack, Text, TextInput } from '@mantine/core'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, cardLinkConflict, type PatientEditorData, type Person, type PersonSelection } from '../api/client'
import { EditorDialog, errorLabel } from '../editor'
import { LoadingState } from '../ui/loading-state'
import { PersonMatchForm, PersonSummary, useOwnPeople } from './person-picker'

type Choice = { profile: Person; selection: PersonSelection }

export function ProfilePicker({
  workspaceId,
  cardId,
  current,
  selectedId,
  hasProfileChanges,
  onClose,
  onSelect,
  onOpenCard,
}: {
  workspaceId: string
  cardId: string
  current: Person
  selectedId: string
  hasProfileChanges: boolean
  onClose: () => void
  onSelect: (data: PatientEditorData, selection: PersonSelection) => void
  onOpenCard: (id: string) => void
}) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const [exact, setExact] = useState(false)
  const [chosen, setChosen] = useState<Choice | null>(null)
  const own = useOwnPeople(workspaceId, search)
  const preview = useMutation({
    mutationFn: (selection: PersonSelection) => api.previewPatientProfile(workspaceId, cardId, selection),
    onSuccess: (data, selection) => onSelect(data, selection),
  })
  const conflict = cardLinkConflict(preview.error)

  function results(matches: Person[], match?: PersonSelection['match']) {
    const available = matches.filter(profile => profile.id !== selectedId)
    if (!available.length)
      return (
        <Text size="sm" c="dimmed">
          {t('No matching profiles.')}
        </Text>
      )
    return available.map(profile => (
      <Paper key={profile.id} withBorder p="sm">
        <Group justify="space-between">
          <PersonSummary profile={profile} />
          <Button
            variant="light"
            size="compact-sm"
            onClick={() =>
              setChosen({
                profile,
                selection: { id: profile.id, match },
              })
            }
          >
            {t('Use this profile')}
          </Button>
        </Group>
      </Paper>
    ))
  }

  return (
    <EditorDialog
      title="Link to an existing patient"
      onClose={() => {
        if (!preview.isPending) onClose()
      }}
      zIndex={320}
      layout="workspace-fixed"
      trapFocus
    >
      {chosen ? (
        <Stack className="profile-picker-panel">
          <Stack className="profile-picker-scroll">
            <Text size="sm">{t('The card and all its medical records will be linked to the selected patient.')}</Text>
            <Paper withBorder p="sm">
              <Stack gap="xs">
                <div>
                  <Text size="xs" c="dimmed">
                    {t('Current patient')}
                  </Text>
                  <PersonSummary profile={current} />
                </div>
                <div>
                  <Text size="xs" c="dimmed">
                    {t('Selected patient')}
                  </Text>
                  <PersonSummary profile={chosen.profile} />
                </div>
              </Stack>
            </Paper>
            {hasProfileChanges && (
              <Alert color="yellow">{t('Unsaved edits to the previous profile will be discarded.')}</Alert>
            )}
            {conflict ? (
              <Alert color="orange" role="alert">
                <Stack gap="xs">
                  <Text size="sm">{t('This person already has a card in this workspace.')}</Text>
                  {conflict.conflicting.deleted ? (
                    <Text size="sm">{t('Restore it from Deleted cards.')}</Text>
                  ) : (
                    <Button variant="light" size="compact-sm" onClick={() => onOpenCard(conflict.conflicting.id)}>
                      {t('Open existing card and discard edits')}
                    </Button>
                  )}
                </Stack>
              </Alert>
            ) : (
              preview.error && (
                <Alert color="red" role="alert">
                  {t(errorLabel(preview.error))}
                </Alert>
              )
            )}
          </Stack>
          <Group justify="space-between">
            <Button
              variant="subtle"
              disabled={preview.isPending}
              onClick={() => {
                preview.reset()
                setChosen(null)
              }}
            >
              {t('Back to search')}
            </Button>
            <Group>
              <Button variant="default" onClick={onClose} disabled={preview.isPending}>
                {t('Cancel')}
              </Button>
              <Button
                loading={preview.isPending}
                disabled={Boolean(conflict)}
                onClick={() => preview.mutate(chosen.selection)}
              >
                {t('Confirm selection')}
              </Button>
            </Group>
          </Group>
        </Stack>
      ) : (
        <Stack className="profile-picker-panel">
          {!exact && (
            <TextInput
              label={t('Search your journals')}
              type="search"
              maxLength={200}
              value={search}
              onChange={event => setSearch(event.currentTarget.value)}
              data-autofocus
            />
          )}
          <Stack className="profile-picker-scroll">
            {exact ? (
              <PersonMatchForm workspaceId={workspaceId}>{(matches, match) => results(matches, match)}</PersonMatchForm>
            ) : (
              <>
                {search.trim().length < 2 ? (
                  <Text size="sm" c="dimmed">
                    {t('Enter at least two characters.')}
                  </Text>
                ) : (
                  (!own || own.isPending) && <LoadingState label={t('Search your journals')} variant="section" />
                )}
                {own?.error && <Alert color="red">{t(errorLabel(own.error, 'Unable to load data. Try again.'))}</Alert>}
                {own?.data && results([...new Map(own.data.map(row => [row.person.id, row.person])).values()])}
              </>
            )}
          </Stack>
          <Group justify="space-between">
            <Button variant="subtle" onClick={() => setExact(value => !value)}>
              {t(exact ? 'Back to search' : 'Search by full name and birth date')}
            </Button>
            <Button variant="default" onClick={onClose}>
              {t('Cancel')}
            </Button>
          </Group>
        </Stack>
      )}
    </EditorDialog>
  )
}
