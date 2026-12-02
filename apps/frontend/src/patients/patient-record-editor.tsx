import { Alert, Button, Group, NativeSelect, Paper, Stack, Text, Textarea, TextInput, Title } from '@mantine/core'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ApiError,
  api,
  cardLinkConflict,
  type PatientDetail,
  type PatientEditorData,
  type PatientEditorInput,
  type PersonSelection,
} from '../api/client'
import { EditorDialog, EditorForm, errorLabel, nullable, tags, value } from '../editor'
import { LoadingState } from '../ui/loading-state'
import { PatientFieldAction } from './patient-field-action'
import { ProfileFields, profileDraft, profilePatch, validateProfileDraft } from './profile-fields'
import { ProfilePicker } from './profile-picker'

const maxCustomFields = 5
type CustomField = PatientDetail['customFields'][number]
type CustomFieldDraft = CustomField & { id: string }

type Props = {
  workspaceId: string
  patient: PatientDetail
  close: () => void
  openCard: (id: string) => void
}

export function PatientRecordEditor({ workspaceId, patient, close, openCard }: Props) {
  const { t } = useTranslation()
  const query = useQuery({
    queryKey: ['workspace', workspaceId, 'patient-editor', patient.id],
    queryFn: ({ signal }) => api.patientEditor(workspaceId, patient.id, signal),
    staleTime: 0,
    gcTime: 0,
  })
  const [picking, setPicking] = useState(false)
  return (
    <EditorDialog title="Edit patient details" onClose={close} closeOnEscape={!picking} layout="workspace">
      {query.isPending && <LoadingState label={t('Loading patient card')} variant="section" />}
      {query.isError && (
        <Alert color="red" role="alert">
          {t(errorLabel(query.error, 'Unable to load data. Try again.'))}
        </Alert>
      )}
      {query.data && (
        <PatientRecordForm initial={query.data} {...{ workspaceId, patient, close, openCard, picking, setPicking }} />
      )}
    </EditorDialog>
  )
}

function PatientRecordForm({
  initial,
  workspaceId,
  patient,
  close,
  openCard,
  picking,
  setPicking,
}: Props & {
  initial: PatientEditorData
  picking: boolean
  setPicking: (value: boolean) => void
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [original] = useState(initial)
  const [editor, setEditor] = useState(original)
  const [cardBefore] = useState(patient)
  const [selected, setSelected] = useState<PersonSelection>()
  const [draft, setDraft] = useState(() => profileDraft(original.profile))
  const [extraFields, setExtraFields] = useState<CustomFieldDraft[]>(() =>
    cardBefore.customFields.map((field, index) => ({ ...field, id: String(index) })),
  )
  const customFields: CustomField[] = extraFields.map(({ label, value }) => ({
    label: label.trim(),
    value: value.trim(),
  }))
  const customFieldsChanged = JSON.stringify(customFields) !== JSON.stringify(cardBefore.customFields)

  function changeCustomField(id: string, change: Partial<CustomField>) {
    setExtraFields(fields => fields.map(field => (field.id === id ? { ...field, ...change } : field)))
  }
  const changes = profilePatch(editor.profile, draft)
  const profileChanged = Object.keys(changes).length > 0
  const profileErrors = editor.canEditProfile
    ? validateProfileDraft(draft, { requireSurname: Boolean(editor.profile.lastName) })
    : {}
  const hasProfileErrors = Object.keys(profileErrors).length > 0
  const localTags = cardBefore.tags.join(', ')

  function select(data: PatientEditorData, selection: PersonSelection) {
    setEditor(data)
    setDraft(profileDraft(data.profile))
    setSelected(data.profile.id === original.profile.id ? undefined : selection)
    setPicking(false)
  }

  async function save(fields: FormData) {
    const card: PatientEditorInput['card'] = {}
    if (value(fields, 'localRecordNumber') !== (cardBefore.localRecordNumber ?? '')) {
      card.localRecordNumber = nullable(fields, 'localRecordNumber')
    }
    if (customFieldsChanged) card.customFields = customFields
    if (value(fields, 'tags') !== localTags) card.tags = tags(fields)
    const rhFactor = nullable(fields, 'rhFactor') as NonNullable<PatientEditorInput['card']['rhFactor']> | null
    if (rhFactor !== (cardBefore.obgyn?.rhFactor ?? null)) card.rhFactor = rhFactor
    await api.savePatientEditor(workspaceId, patient.id, {
      expectedPersonId: cardBefore.personId,
      link: selected,
      profile: editor.canEditProfile && profileChanged ? changes : undefined,
      card,
    })
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['workspace'] }),
      queryClient.invalidateQueries({ queryKey: ['people'] }),
    ])
  }

  return (
    <>
      <EditorForm
        save={save}
        onCancel={close}
        requireChanges
        saveDisabled={hasProfileErrors}
        extraDirty={Boolean(selected || profileChanged || customFieldsChanged)}
      >
        {(error: unknown) => {
          const fieldError = (field: string) =>
            error instanceof ApiError &&
            error.data?.fields?.some(path => path === field || path.startsWith(`${field}.`))
              ? t(errorLabel(error))
              : undefined
          const conflict = cardLinkConflict(error)
          return (
            <>
              <Stack gap="sm" component="section" aria-label={t('Patient profile')}>
                <Group gap="xs">
                  <Title order={3} size="h5">
                    {t('Patient profile')}
                  </Title>
                  <PatientFieldAction
                    icon="link"
                    label={t('Link to an existing patient')}
                    onClick={() => setPicking(true)}
                  />
                </Group>
                {!editor.canEditProfile && (
                  <Alert>{t('Contact the registry administrator to edit this shared profile.')}</Alert>
                )}
                {editor.canEditProfile && editor.sharedAcrossJournals && (
                  <Alert color="yellow">
                    {t('Profile changes will appear in every journal that has a card for this patient.')}
                  </Alert>
                )}
                {selected && (
                  <Alert role="status">{t('The new link and all edits will be saved when you click Save.')}</Alert>
                )}
                <ProfileFields
                  key={editor.profile.id}
                  draft={draft}
                  onChange={setDraft}
                  readOnly={!editor.canEditProfile}
                  requireSurname={Boolean(editor.profile.lastName)}
                  error={field => (profileErrors[field] ? t(profileErrors[field]) : fieldError(`profile.${field}`))}
                />
              </Stack>
              <Stack gap="sm" component="section" aria-label={t('Patient card details')}>
                <Title order={3} size="h5">
                  {t('Patient card details')}
                </Title>
                <TextInput
                  name="localRecordNumber"
                  label={t('Record number')}
                  defaultValue={patient.localRecordNumber ?? ''}
                  maxLength={200}
                  error={fieldError('card.localRecordNumber')}
                />
                <TextInput
                  name="tags"
                  label={t('Tags (comma-separated)')}
                  defaultValue={localTags}
                  error={fieldError('card.tags')}
                />
                <NativeSelect
                  name="rhFactor"
                  label={t('Rh factor')}
                  defaultValue={patient.obgyn?.rhFactor ?? ''}
                  error={fieldError('card.rhFactor')}
                  data={[
                    { value: '', label: t('Unknown') },
                    { value: 'positive', label: t('Rh positive') },
                    { value: 'negative', label: t('Rh negative') },
                  ]}
                />
                {extraFields.map((field, index) => (
                  <Paper key={field.id} withBorder p="sm">
                    <Stack gap="xs">
                      <Group align="end" wrap="nowrap">
                        <TextInput
                          label={t('Field name')}
                          value={field.label}
                          maxLength={200}
                          required
                          flex={1}
                          miw={0}
                          error={fieldError(`card.customFields.${index}.label`)}
                          onChange={event => changeCustomField(field.id, { label: event.currentTarget.value })}
                        />
                        <Button
                          variant="subtle"
                          color="red"
                          aria-label={t('Remove field {{number}}', { number: index + 1 })}
                          onClick={() => setExtraFields(fields => fields.filter(item => item.id !== field.id))}
                        >
                          {t('Remove')}
                        </Button>
                      </Group>
                      <Textarea
                        label={t('Field value')}
                        value={field.value}
                        required
                        maxLength={32_000}
                        autosize
                        minRows={1}
                        maxRows={5}
                        error={fieldError(`card.customFields.${index}.value`)}
                        onChange={event => changeCustomField(field.id, { value: event.currentTarget.value })}
                      />
                    </Stack>
                  </Paper>
                ))}
                <Group gap="xs">
                  <Button
                    variant="subtle"
                    disabled={extraFields.length >= maxCustomFields}
                    onClick={() =>
                      setExtraFields(fields => [...fields, { id: crypto.randomUUID(), label: '', value: '' }])
                    }
                  >
                    {t('Add field')}
                  </Button>
                  {extraFields.length >= maxCustomFields && (
                    <Text size="xs" c="dimmed">
                      {t('Up to five additional fields.')}
                    </Text>
                  )}
                </Group>
              </Stack>
              {conflict && (
                <Alert color="orange" role="alert">
                  <Stack gap="xs">
                    <Text size="sm">{t('This person already has a card in this workspace.')}</Text>
                    {conflict.conflicting.deleted ? (
                      <Text size="sm">{t('Restore it from Deleted cards.')}</Text>
                    ) : (
                      <Button variant="light" size="compact-sm" onClick={() => openCard(conflict.conflicting.id)}>
                        {t('Open existing card and discard edits')}
                      </Button>
                    )}
                  </Stack>
                </Alert>
              )}
            </>
          )
        }}
      </EditorForm>
      {picking && (
        <ProfilePicker
          workspaceId={workspaceId}
          cardId={patient.id}
          current={original.profile}
          selectedId={editor.profile.id}
          hasProfileChanges={profileChanged}
          onClose={() => setPicking(false)}
          onSelect={select}
          onOpenCard={openCard}
        />
      )}
    </>
  )
}
