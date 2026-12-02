import { Alert, Group, Paper, Stack, Text, TextInput, Title } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router'
import { api, type PersonDetail } from '../api/client'
import { EditorDialog, EditorForm, errorLabel, nullable } from '../editor'
import { formatDate } from '../i18n'
import { IconAction, iconStroke } from '../ui/icon-action'
import { LoadingState } from '../ui/loading-state'
import { ClinicalProfileFields, type RhFactor, rhFactorLabel } from './clinical-profile-fields'
import type { RenderPatientHeader } from './patient-details'
import { patientName } from './patient-format'
import { ProfileFields, profileDraft, profilePatch, profileValues, validateProfileDraft } from './profile-fields'

const labels = {
  lastName: 'Current surname',
  surnameHistory: 'Previous surnames',
  firstName: 'First name',
  patronymic: 'Patronymic',
  birthDate: 'Date of birth',
  contactPhone: 'Contact phone',
  phones: 'Shared phones',
} as const

function PersonForm({ profile, close }: { profile: PersonDetail; close: () => void }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState(() => profileDraft(profile))
  const profileErrors = validateProfileDraft(draft, { requireSurname: true })
  const hasProfileErrors = Object.keys(profileErrors).length > 0
  async function save(fields: FormData) {
    const rhFactor = nullable(fields, 'rhFactor') as RhFactor
    await api.editPerson(profile.id, {
      ...profileValues(draft),
      clinical: rhFactor === profile.clinical.rhFactor ? undefined : { rhFactor },
    })
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['people'] }),
      queryClient.invalidateQueries({ queryKey: ['workspace'] }),
    ])
  }

  return (
    <EditorDialog title="Edit patient profile" onClose={close}>
      <EditorForm
        save={save}
        onCancel={close}
        requireChanges
        saveDisabled={hasProfileErrors}
        extraDirty={Object.keys(profilePatch(profile, draft)).length > 0}
      >
        <ProfileFields
          draft={draft}
          onChange={setDraft}
          requireSurname
          error={field => (profileErrors[field] ? t(profileErrors[field]) : undefined)}
        />
        <ClinicalProfileFields rhFactor={profile.clinical.rhFactor} />
      </EditorForm>
    </EditorDialog>
  )
}

function PersonProfile({
  id,
  renderHeader,
  close,
}: {
  id: string
  renderHeader: RenderPatientHeader
  close: () => void
}) {
  const { t, i18n } = useTranslation()
  const [editing, setEditing] = useState(false)
  const query = useQuery({ queryKey: ['people', id], queryFn: ({ signal }) => api.person(id, signal) })

  const header = renderHeader(query.data && patientName(query.data), t('Back to registry'), close)

  if (query.isPending) {
    return (
      <>
        {header}
        <LoadingState label={t('Personal data')} variant="page" />
      </>
    )
  }
  if (query.error) {
    return (
      <>
        {header}
        <Alert color="red">{t(errorLabel(query.error, 'Unable to load data. Try again.'))}</Alert>
      </>
    )
  }
  const profile = query.data
  const keys = Object.keys(labels) as (keyof typeof labels)[]
  function display(field: keyof typeof labels, value: PersonDetail['history'][number]['before'][keyof typeof labels]) {
    if (!value || (Array.isArray(value) && !value.length)) return t('Unknown')
    if (Array.isArray(value))
      return value
        .map(item =>
          typeof item === 'string' ? item : item.primary ? `${item.number} (${t('Primary phone')})` : item.number,
        )
        .join(', ')
    return field === 'birthDate' ? formatDate(value) : value
  }

  return (
    <Stack gap="md">
      {header}
      <Paper withBorder p="md" radius="md">
        <Group justify="space-between" align="flex-start" wrap="nowrap" gap="sm">
          <dl className="patient-fields" style={{ flex: 1, minWidth: 0 }}>
            <div>
              <Text component="dt" size="xs" c="dimmed">
                {t('Date of birth')}
              </Text>
              <Text component="dd" size="sm" m={0}>
                {display('birthDate', profile.birthDate)}
              </Text>
            </div>
            <div>
              <Text component="dt" size="xs" c="dimmed">
                {t('Rh factor')}
              </Text>
              <Text component="dd" size="sm" m={0}>
                {t(rhFactorLabel(profile.clinical.rhFactor))}
              </Text>
            </div>
            {profile.contactPhone && (
              <div>
                <Text component="dt" size="xs" c="dimmed">
                  {t('Contact phone')}
                </Text>
                <Text component="dd" size="sm" m={0}>
                  {profile.contactPhone}
                </Text>
              </div>
            )}
            {profile.surnameHistory.length > 0 && (
              <div>
                <Text component="dt" size="xs" c="dimmed">
                  {t('Previous surnames')}
                </Text>
                <Text component="dd" size="sm" m={0}>
                  {profile.surnameHistory.join(', ')}
                </Text>
              </div>
            )}
          </dl>
          <IconAction label={t('Edit patient profile')} variant="light" size={34} onClick={() => setEditing(true)}>
            <Pencil size={16} strokeWidth={iconStroke} aria-hidden="true" />
          </IconAction>
        </Group>
      </Paper>
      <Title order={3} size="h4">
        {t('Change history')}
      </Title>
      {!profile.history.length && <Text c="dimmed">{t('No changes recorded.')}</Text>}
      {profile.history.map(change => (
        <Paper withBorder p="md" radius="md" key={change.id}>
          <Stack gap="xs">
            <Group gap="xs">
              <Text fw={600}>{change.authorName}</Text>
              <Text size="sm" c="dimmed">
                {new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(
                  new Date(change.createdAt),
                )}
              </Text>
            </Group>
            {keys
              .filter(key => Object.hasOwn(change.before, key))
              .map(key => (
                <div key={key}>
                  <Text fw={500} size="sm">
                    {t(labels[key])}
                  </Text>
                  <Text size="sm">
                    {t('Previous value')} · {display(key, change.before[key])}
                  </Text>
                  <Text size="sm">
                    {t('New value')} · {display(key, change.after[key])}
                  </Text>
                </div>
              ))}
          </Stack>
        </Paper>
      ))}
      {editing && <PersonForm profile={profile} close={() => setEditing(false)} />}
    </Stack>
  )
}

export function PersonEditor({ renderHeader }: { renderHeader: RenderPatientHeader }) {
  const { t } = useTranslation()
  const { personId } = useParams()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [debounced] = useDebouncedValue(search.trim(), 200)
  const results = useQuery({
    queryKey: ['people', 'search', debounced],
    enabled: Boolean(debounced),
    queryFn: ({ signal }) => api.searchPeople(debounced, signal),
  })

  if (personId) {
    return <PersonProfile key={personId} id={personId} renderHeader={renderHeader} close={() => navigate('/people')} />
  }

  return (
    <Stack gap="md">
      <TextInput
        type="search"
        label={t('Search people')}
        placeholder={t('Last name')}
        value={search}
        maxLength={200}
        onChange={event => setSearch(event.currentTarget.value)}
      />
      {debounced && (
        <>
          {results.isPending && <LoadingState label={t('Search people')} variant="section" />}
          {results.error && (
            <Alert color="red">{t(errorLabel(results.error, 'Unable to load data. Try again.'))}</Alert>
          )}
          {results.isSuccess && !results.data.length && <Text c="dimmed">{t('No matching profiles.')}</Text>}
          {results.data && results.data.length > 0 && (
            <ul className="patient-list">
              {results.data.map(profile => (
                <li key={profile.id}>
                  <Link to={`/people/${profile.id}`} className="person-row">
                    <Text component="span" fw={650} size="sm" className="person-row-name">
                      {patientName(profile)}
                    </Text>
                    <Text component="span" size="xs" c="dimmed">
                      {profile.birthDate ? formatDate(profile.birthDate) : t('Birth date unknown')}
                      {profile.surnameHistory.length > 0 && ` · ${profile.surnameHistory.join(', ')}`}
                    </Text>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Stack>
  )
}
