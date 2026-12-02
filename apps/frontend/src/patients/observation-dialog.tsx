import { NativeSelect, Textarea, TextInput } from '@mantine/core'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ObservationWrite, PatientDetail, Workspace } from '../api/client'
import { EditorDialog, EditorForm, nullable, tags, value } from '../editor'
import type { Observation } from './patient-format'
import { statusLabels } from './patient-format'

export type ObservationEditorProps = {
  item?: Observation
  defaultType: Workspace['defaultCaseType']
  patient: PatientDetail
  close: () => void
  save: (input: ObservationWrite) => Promise<unknown>
}

export function commonObservationFields(fields: FormData) {
  return { reason: nullable(fields, 'reason'), tags: tags(fields) }
}

export function ObservationDialog({
  item,
  close,
  submit,
  children,
  extraDirty,
  saveDisabled,
}: {
  item?: Observation
  close: () => void
  submit: (fields: FormData) => Promise<unknown>
  children: ReactNode
  extraDirty?: boolean
  saveDisabled?: boolean
}) {
  const { t } = useTranslation()
  return (
    <EditorDialog title={item ? 'Edit observation' : 'Add observation'} onClose={close}>
      <EditorForm
        save={submit}
        onCancel={close}
        requireChanges={Boolean(item)}
        extraDirty={extraDirty}
        saveDisabled={saveDisabled}
      >
        {children}
        <Textarea name="reason" label={t('Reason for visit')} defaultValue={item?.reason ?? ''} autosize />
        <TextInput name="tags" label={t('Tags (comma-separated)')} defaultValue={item?.tags.join(', ') ?? ''} />
      </EditorForm>
    </EditorDialog>
  )
}

const generalStatuses = ['monitoring', 'no_followup'] as const

export function GeneralObservationEditor({ item, close, save }: ObservationEditorProps) {
  const { t } = useTranslation()
  return (
    <ObservationDialog
      item={item}
      close={close}
      submit={fields =>
        save({
          ...commonObservationFields(fields),
          caseType: 'general',
          status: value(fields, 'generalStatus') as (typeof generalStatuses)[number],
        })
      }
    >
      <NativeSelect
        name="generalStatus"
        label={t('Status')}
        defaultValue={item?.caseType === 'general' ? item.status : 'monitoring'}
        data={generalStatuses.map(val => ({ value: val, label: t(statusLabels[val]) }))}
      />
    </ObservationDialog>
  )
}
