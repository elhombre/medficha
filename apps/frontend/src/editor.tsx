import { Alert, Button, Group, Modal, type ModalProps, Stack } from '@mantine/core'
import { useMutation } from '@tanstack/react-query'
import {
  createContext,
  type FormEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import { ApiError } from './api/client'
import { FieldHelpActivity } from './ui/field-help'

type RegisterDirty = (id: symbol, dirty: boolean) => void
export const UnsavedChanges = createContext<RegisterDirty>(() => {})

export class FormValidationError extends Error {}

export function useDirty(dirty: boolean) {
  const register = useContext(UnsavedChanges)
  const key = useRef(Symbol())
  useEffect(() => {
    const id = key.current
    register(id, dirty)
    return () => register(id, false)
  }, [dirty, register])
}

export function errorLabel(error: unknown, fallback = 'Unable to save changes. Try again.') {
  if (error instanceof FormValidationError) return error.message
  if (!(error instanceof ApiError)) return fallback
  if (error.data?.code === 'attachment_storage_unavailable') return 'Attachment storage is unavailable.'
  if (error.data?.code === 'patient_birth_date_required') return 'Enter a birth date to create a patient card.'
  if (error.data?.code === 'patient_future_birth_date') return 'The birth date cannot be in the future.'
  if (error.data?.code === 'patient_surnames_invalid') return 'Enter a current surname and remove duplicate surnames.'
  if (error.data?.code === 'shared_profile_read_only')
    return 'Contact the registry administrator to edit this shared profile.'
  if (error.data?.code === 'clinic_unavailable') return 'Choose an active clinic.'
  if (error.data?.code === 'clinic_name_conflict') return 'A clinic with this name already exists.'
  if (error.data?.code === 'reference_code_conflict')
    return 'A reference entry with this code already exists in this catalog.'
  if (error.data?.code === 'reserved_reference_code') return 'The code "other" is reserved for free-text diagnoses.'
  if (error.data?.code === 'system_reference_protected') return 'System reference entries cannot be archived.'
  if (error.data?.code === 'archived_diagnosis_code') return 'Archived diagnoses cannot be added to new records.'
  if (error.data?.code === 'invalid_diagnosis_code') return 'Choose a diagnosis from the reference directory.'
  if (error.data?.code === 'duplicate_diagnosis') return 'Each diagnosis can appear only once.'
  if (error.data?.code === 'diagnosis_parameter_format_in_use')
    return 'Saved diagnoses use this parameter format. Create a new entry for the new format.'
  if (error.data?.code === 'diagnosis_parameter_option_in_use')
    return 'Saved diagnoses use an option you removed. Restore the option or create a new entry.'
  if (error.data?.code === 'archived_event_type') return 'Choose an active event type. This type is archived.'
  if (error.data?.code === 'event_type_case_mismatch') return 'This event type is unavailable for this observation.'
  if (error.data?.code === 'duplicate_school_lesson') return 'This school lesson is already recorded.'
  if (error.data?.code === 'chorion_count') return 'Chorion count cannot exceed fetus count.'
  switch (error.status) {
    case 400:
      return 'Check the values in the form.'
    case 401:
      return 'Your session expired. Sign in again.'
    case 403:
      return 'You do not have permission for this action.'
    case 404:
      return 'The requested record is unavailable.'
    case 409:
      return 'The record changed. Reload and try again.'
    case 413:
      return 'The file is too large.'
    case 415:
      return 'Choose a JPEG, PNG or PDF file.'
    case 503:
      return 'Attachment storage is unavailable.'
    default:
      return fallback
  }
}

export const value = (fields: FormData, name: string) => String(fields.get(name) ?? '')
export const nullable = (fields: FormData, name: string) => (value(fields, name).trim() ? value(fields, name) : null)
export const decimal = (fields: FormData, name: string) => {
  const raw = nullable(fields, name)
  if (raw === null) return null
  const parsed = Number(raw)
  if (!Number.isFinite(parsed)) throw new FormValidationError('Check the values in the form.')
  return parsed
}
export const integer = (fields: FormData, name: string) => {
  const parsed = decimal(fields, name)
  if (parsed === null) return null
  if (!Number.isSafeInteger(parsed)) throw new FormValidationError('Check the values in the form.')
  return parsed
}
export const tags = (fields: FormData) =>
  value(fields, 'tags')
    .split(',')
    .map(tag => tag.trim())
    .filter(Boolean)

function formSnapshot(form: HTMLFormElement): string {
  const entries: [string, string][] = []
  for (const [key, val] of new FormData(form).entries()) {
    entries.push([key, typeof val === 'string' ? val : val.name])
  }
  return JSON.stringify(entries)
}

function checkFormValid(form: HTMLFormElement): boolean {
  if (!form.checkValidity()) return false
  for (const el of Array.from(form.elements)) {
    if (
      (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) &&
      el.required &&
      !el.disabled &&
      !el.readOnly &&
      el.type !== 'checkbox' &&
      el.type !== 'radio' &&
      el.type !== 'file' &&
      el.value.trim().length === 0
    ) {
      return false
    }
  }
  return true
}

export function EditorForm<Result>({
  save,
  onSaved,
  onCancel,
  children,
  button = 'Save',
  extraDirty = false,
  saveDisabled = false,
  requireChanges = false,
  ready = true,
}: {
  save: (fields: FormData) => Promise<Result>
  onSaved?: (result: Result) => void
  onCancel: () => void
  children: ReactNode | ((error: unknown) => ReactNode)
  button?: string
  extraDirty?: boolean
  saveDisabled?: boolean
  requireChanges?: boolean
  ready?: boolean
}) {
  const { t } = useTranslation()
  const formRef = useRef<HTMLFormElement>(null)
  const initialSnapshotRef = useRef<string | null>(null)
  const childDirtyMapRef = useRef(new Map<symbol, boolean>())
  const [formDirty, setFormDirty] = useState(false)
  const [childDirty, setChildDirty] = useState(false)
  const [formValid, setFormValid] = useState(true)

  const registerChildDirty = useCallback<RegisterDirty>((id, dirty) => {
    if (dirty) childDirtyMapRef.current.set(id, true)
    else childDirtyMapRef.current.delete(id)
    setChildDirty(childDirtyMapRef.current.size > 0)
  }, [])

  const syncFormState = useCallback(() => {
    const form = formRef.current
    if (!form) return
    if (initialSnapshotRef.current !== null) {
      setFormDirty(formSnapshot(form) !== initialSnapshotRef.current)
    }
    setFormValid(checkFormValid(form))
  }, [])

  useLayoutEffect(() => {
    const form = formRef.current
    if (!form || !ready) return
    initialSnapshotRef.current = formSnapshot(form)
    setFormDirty(false)
    setFormValid(checkFormValid(form))
  }, [ready])

  useEffect(() => {
    const form = formRef.current
    if (!form) return
    const observer = new MutationObserver(() => syncFormState())
    observer.observe(form, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['value', 'required', 'disabled', 'readonly'],
    })
    return () => observer.disconnect()
  }, [syncFormState])

  useEffect(() => {
    syncFormState()
  }, [childDirty, extraDirty, syncFormState])

  const isDirty = formDirty || childDirty || extraDirty
  useDirty(isDirty)

  const disabled = saveDisabled || !formValid || (requireChanges && !isDirty)
  const mutation = useMutation({ mutationFn: save, onSuccess: onSaved ?? onCancel })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!mutation.isPending && !disabled) mutation.mutate(new FormData(event.currentTarget))
  }

  return (
    <UnsavedChanges.Provider value={registerChildDirty}>
      <form ref={formRef} onSubmit={submit} onInput={syncFormState} onChange={syncFormState}>
        <Stack gap="md">
          <fieldset className="editor-fields" disabled={mutation.isPending}>
            <Stack gap="md">{typeof children === 'function' ? children(mutation.error) : children}</Stack>
          </fieldset>
          {mutation.error && (
            <Alert color="red" role="alert">
              {t(errorLabel(mutation.error))}
            </Alert>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={onCancel} disabled={mutation.isPending}>
              {t('Cancel')}
            </Button>
            <Button type="submit" loading={mutation.isPending} disabled={disabled}>
              {t(button)}
            </Button>
          </Group>
        </Stack>
      </form>
    </UnsavedChanges.Provider>
  )
}

export function EditorDialog({
  title,
  headerAction,
  onClose,
  children,
  opened = true,
  closeOnEscape = true,
  trapFocus = false,
  zIndex = 300,
  size = 'lg',
  layout,
}: {
  title: string
  headerAction?: ReactNode
  onClose: () => void
  children: ReactNode
  opened?: boolean
  closeOnEscape?: boolean
  trapFocus?: boolean
  zIndex?: number
  size?: ModalProps['size']
  layout?: 'workspace' | 'workspace-fixed'
}) {
  const { t } = useTranslation()
  const fixed = layout === 'workspace-fixed'
  const [openHelp, setOpenHelp] = useState(0)
  const registerHelp = useCallback((change: 1 | -1) => setOpenHelp(current => current + change), [])
  const modalProps = {
    opened,
    onClose,
    centered: true,
    size,
    zIndex,
    styles: fixed
      ? {
          content: {
            height: 'min(31rem, var(--workspace-dialog-height))',
          },
          body: {
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          },
        }
      : undefined,
    trapFocus,
    closeOnEscape: closeOnEscape && openHelp === 0,
    closeOnClickOutside: false,
  } satisfies ModalProps
  const content = <FieldHelpActivity.Provider value={registerHelp}>{children}</FieldHelpActivity.Provider>

  if (headerAction) {
    return (
      <Modal.Root {...modalProps} radius="lg">
        <Modal.Overlay />
        <Modal.Content radius="lg">
          <Modal.Header>
            <Modal.Title>{t(title)}</Modal.Title>
            <Group className="editor-dialog-header-actions" gap="xs" wrap="nowrap">
              {headerAction}
              <Modal.CloseButton aria-label={t('Close')} />
            </Group>
          </Modal.Header>
          <Modal.Body>{content}</Modal.Body>
        </Modal.Content>
      </Modal.Root>
    )
  }

  return (
    <Modal {...modalProps} title={t(title)} closeButtonProps={{ 'aria-label': t('Close') }}>
      {content}
    </Modal>
  )
}

export function ConfirmDelete({
  title,
  remove,
  onClose,
  children,
  disabled,
}: {
  title: string
  remove: () => Promise<unknown>
  onClose: () => void
  children?: ReactNode
  disabled?: boolean
}) {
  const { t } = useTranslation()
  const mutation = useMutation({ mutationFn: remove, onSuccess: onClose })
  return (
    <EditorDialog
      title={title}
      size="md"
      onClose={() => {
        if (!mutation.isPending) onClose()
      }}
    >
      <Stack>
        {children ?? <p>{t('This action permanently deletes the selected record.')}</p>}
        {mutation.error && (
          <Alert color="red" role="alert">
            {t(errorLabel(mutation.error))}
          </Alert>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={mutation.isPending}>
            {t('Cancel')}
          </Button>
          <Button color="red" onClick={() => mutation.mutate()} loading={mutation.isPending} disabled={disabled}>
            {t('Delete')}
          </Button>
        </Group>
      </Stack>
    </EditorDialog>
  )
}
