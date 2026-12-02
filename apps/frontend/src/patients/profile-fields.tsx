import { Button, Group, Stack, Text, TextInput } from '@mantine/core'
import dayjs from 'dayjs'
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { PersonEditInput } from '../api/client'
import { DateField } from '../date-field'
import { PatientFieldAction } from './patient-field-action'

type Profile = Omit<PersonEditInput, 'contactPhone'> & { contactPhone: string | null }
type SurnameRow = { id: string; name: string }
export type ProfileDraft = Omit<Profile, 'surnameHistory'> & { surnameHistory: SurnameRow[] }
export type ProfileErrors = Partial<Record<keyof Profile, string>>

export function validateProfileDraft(draft: ProfileDraft, options?: { requireSurname?: boolean }): ProfileErrors {
  const errors: ProfileErrors = {}
  const lastName = draft.lastName?.trim() ?? ''
  if (options?.requireSurname && !lastName) {
    errors.lastName = 'Enter a current surname and remove duplicate surnames.'
  }
  const seen = new Set<string>()
  if (lastName) seen.add(lastName.toLocaleLowerCase())
  for (const row of draft.surnameHistory) {
    const normalized = row.name.trim().toLocaleLowerCase()
    if (!normalized) continue
    if (seen.has(normalized)) {
      errors.surnameHistory = 'Enter a current surname and remove duplicate surnames.'
      break
    }
    seen.add(normalized)
  }
  if (draft.birthDate && draft.birthDate > dayjs().format('YYYY-MM-DD')) {
    errors.birthDate = 'The birth date cannot be in the future.'
  }
  return errors
}

export function profileDraft(profile: Profile): ProfileDraft {
  return {
    lastName: profile.lastName,
    firstName: profile.firstName,
    patronymic: profile.patronymic,
    birthDate: profile.birthDate,
    surnameHistory: profile.surnameHistory.map((name, index) => ({ id: String(index), name })),
    contactPhone: profile.contactPhone,
  }
}

export function profileValues(draft: ProfileDraft): Profile {
  return {
    lastName: draft.lastName?.trim() || null,
    firstName: draft.firstName?.trim() || null,
    patronymic: draft.patronymic?.trim() || null,
    birthDate: draft.birthDate,
    surnameHistory: draft.surnameHistory.map(item => item.name.trim()),
    contactPhone: draft.contactPhone?.trim() || null,
  }
}

export function profilePatch(original: Profile, draft: ProfileDraft) {
  const previous = profileValues(profileDraft(original))
  const values = profileValues(draft)
  const changes: Partial<Profile> = {}
  function include<Key extends keyof Profile>(key: Key) {
    if (JSON.stringify(previous[key]) !== JSON.stringify(values[key])) changes[key] = values[key]
  }
  for (const key of ['lastName', 'firstName', 'patronymic', 'birthDate', 'surnameHistory', 'contactPhone'] as const) {
    include(key)
  }
  return changes
}

export function ProfileFields({
  draft,
  onChange,
  readOnly = false,
  requireSurname = false,
  error,
}: {
  draft: ProfileDraft
  onChange: (value: ProfileDraft) => void
  readOnly?: boolean
  requireSurname?: boolean
  error?: (field: keyof Profile) => string | undefined
}) {
  const { t } = useTranslation()
  const surnameToFocus = useRef<string | null>(null)
  const surnameError = error?.('surnameHistory')

  function addSurname() {
    const id = crypto.randomUUID()
    surnameToFocus.current = id
    onChange({ ...draft, surnameHistory: [{ id, name: '' }, ...draft.surnameHistory] })
  }

  return (
    <Stack gap="sm">
      <Group align="end" wrap="nowrap">
        <TextInput
          label={t('Current surname')}
          value={draft.lastName ?? ''}
          required={requireSurname && !readOnly}
          readOnly={readOnly}
          error={error?.('lastName')}
          flex={1}
          miw={0}
          maxLength={200}
          onChange={event => onChange({ ...draft, lastName: event.currentTarget.value })}
        />
        {!readOnly && (
          <PatientFieldAction
            icon="add"
            label={t('Add previous surname')}
            disabled={draft.surnameHistory.length >= 100}
            onClick={addSurname}
          />
        )}
      </Group>
      {(draft.surnameHistory.length > 0 || surnameError) && (
        <Stack gap="xs">
          {draft.surnameHistory.map(item => (
            <Group key={item.id} align="end">
              <TextInput
                label={t('Previous surnames')}
                ref={input => {
                  if (input && surnameToFocus.current === item.id) {
                    surnameToFocus.current = null
                    input.focus()
                  }
                }}
                value={item.name}
                readOnly={readOnly}
                required={!readOnly}
                flex={1}
                maxLength={200}
                onChange={event => {
                  const name = event.currentTarget.value
                  onChange({
                    ...draft,
                    surnameHistory: draft.surnameHistory.map(row => (row.id === item.id ? { ...row, name } : row)),
                  })
                }}
              />
              {!readOnly && (
                <Group gap="xs">
                  <Button
                    variant="light"
                    disabled={!item.name.trim()}
                    onClick={() =>
                      onChange({
                        ...draft,
                        lastName: item.name,
                        surnameHistory: draft.lastName?.trim()
                          ? draft.surnameHistory.map(row =>
                              row.id === item.id ? { ...row, name: draft.lastName ?? '' } : row,
                            )
                          : draft.surnameHistory.filter(row => row.id !== item.id),
                      })
                    }
                  >
                    {t('Make current')}
                  </Button>
                  <Button
                    color="red"
                    variant="subtle"
                    onClick={() =>
                      onChange({
                        ...draft,
                        surnameHistory: draft.surnameHistory.filter(row => row.id !== item.id),
                      })
                    }
                  >
                    {t('Remove')}
                  </Button>
                </Group>
              )}
            </Group>
          ))}
          {surnameError && (
            <Text size="sm" c="red">
              {surnameError}
            </Text>
          )}
        </Stack>
      )}
      <TextInput
        label={t('First name')}
        value={draft.firstName ?? ''}
        readOnly={readOnly}
        error={error?.('firstName')}
        maxLength={200}
        onChange={event => onChange({ ...draft, firstName: event.currentTarget.value })}
      />
      <TextInput
        label={t('Patronymic')}
        value={draft.patronymic ?? ''}
        readOnly={readOnly}
        error={error?.('patronymic')}
        maxLength={200}
        onChange={event => onChange({ ...draft, patronymic: event.currentTarget.value })}
      />
      <DateField
        label={t('Date of birth')}
        value={draft.birthDate}
        readOnly={readOnly}
        error={error?.('birthDate')}
        onChange={birthDate => onChange({ ...draft, birthDate })}
      />
      <TextInput
        label={t('Contact phone')}
        type="tel"
        value={draft.contactPhone ?? ''}
        readOnly={readOnly}
        maxLength={200}
        error={error?.('contactPhone')}
        onChange={event => onChange({ ...draft, contactPhone: event.currentTarget.value })}
      />
    </Stack>
  )
}
