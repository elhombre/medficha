import { Anchor, Badge, Button, Group, NativeSelect, Paper, Stack, Text, Textarea, Title, Tooltip } from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { Paperclip, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Attachment, api, type Note, type NoteWrite } from '../api/client'
import { ConfirmDelete, EditorDialog, EditorForm, value } from '../editor'
import { IconAction, iconStroke } from '../ui/icon-action'

type Action =
  | { type: 'edit'; note?: Note }
  | { type: 'delete'; note: Note }
  | { type: 'upload'; note: Note; file?: Attachment }
  | { type: 'delete-file'; note: Note; file: Attachment }

function FileForm({
  action,
  close,
  save,
}: {
  action: Extract<Action, { type: 'upload' }>
  close: () => void
  save: (file: File) => Promise<unknown>
}) {
  const { t } = useTranslation()
  const mobile = useMediaQuery('(max-width: 47.99em)', undefined, { getInitialValueInEffect: false })
  const input = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  return (
    <EditorDialog title={action.file ? 'Replace attachment' : 'Add attachment'} onClose={close}>
      <EditorForm
        save={() => {
          if (!file) return Promise.reject(new Error('Choose an attachment.'))
          return save(file)
        }}
        onCancel={close}
        extraDirty={Boolean(file)}
        saveDisabled={!file}
      >
        <Text c="dimmed" size="sm">
          {t('JPEG, PNG or PDF, up to 20 MB')}
        </Text>
        <input
          ref={input}
          aria-label={t('Choose file')}
          type="file"
          hidden
          accept="image/jpeg,image/png,application/pdf"
          onChange={event => {
            const selected = event.currentTarget.files?.[0]
            if (selected) setFile(selected)
          }}
        />
        {mobile && (
          <input
            ref={camera}
            aria-label={t('Take a photo')}
            type="file"
            hidden
            capture="environment"
            accept="image/jpeg,image/png"
            onChange={event => {
              const photo = event.currentTarget.files?.[0]
              if (photo) setFile(photo)
            }}
          />
        )}
        <Group>
          <Button variant="light" onClick={() => input.current?.click()}>
            {t('Choose file')}
          </Button>
          {mobile && (
            <Button variant="light" onClick={() => camera.current?.click()}>
              {t('Take a photo')}
            </Button>
          )}
        </Group>
        {file && <Text size="sm">{file.name}</Text>}
      </EditorForm>
    </EditorDialog>
  )
}

export function PatientNotes({
  notes,
  workspaceId,
  cardId,
  writable,
  refresh,
}: {
  notes: Note[]
  workspaceId: string
  cardId: string
  writable: boolean
  refresh: () => Promise<unknown>
}) {
  const { t, i18n } = useTranslation()
  const [action, setAction] = useState<Action | null>(null)
  const [filters, setFilters] = useState({ clinical: true, private: true })
  const close = () => setAction(null)
  const visibleNotes = notes.filter(note => filters[note.visibility])
  let emptyMessage = 'No notes yet.'
  if (!filters.clinical && !filters.private) emptyMessage = 'Select at least one note type.'
  else if (notes.length) emptyMessage = 'No notes of the selected types.'
  const dateTime = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' })

  async function saveNote(fields: FormData, current?: Note) {
    const values = { visibility: value(fields, 'visibility') as NoteWrite['visibility'], text: value(fields, 'text') }
    if (current) {
      await api.editNote(workspaceId, cardId, current.id, values)
    } else {
      await api.createNote(workspaceId, cardId, values)
    }
    await refresh()
  }

  return (
    <Stack>
      <Group justify="space-between" wrap="nowrap">
        <Title order={3} size="h4">
          {t('Notes')}
        </Title>
        {writable && (
          <IconAction label={t('Add note')} variant="filled" size={34} onClick={() => setAction({ type: 'edit' })}>
            <Plus size={18} strokeWidth={iconStroke} aria-hidden="true" />
          </IconAction>
        )}
      </Group>
      {writable && (
        <Group gap="xs" role="group" aria-label={t('Filter notes by type')}>
          {(['clinical', 'private'] as const).map(visibility => (
            <Button
              key={visibility}
              size="compact-sm"
              variant={filters[visibility] ? 'light' : 'default'}
              aria-pressed={filters[visibility]}
              onClick={() => setFilters(current => ({ ...current, [visibility]: !current[visibility] }))}
            >
              {t(visibility === 'clinical' ? 'Clinical notes' : 'Private notes')}
            </Button>
          ))}
        </Group>
      )}
      {visibleNotes.length ? (
        visibleNotes.map(note => (
          <Paper withBorder p="sm" radius="md" key={note.id}>
            <Stack gap="xs">
              <Group justify="space-between" wrap="nowrap">
                <Group gap="xs">
                  <Text size="xs" c="dimmed">
                    {dateTime.format(new Date(note.createdAt))}
                  </Text>
                  <Tooltip
                    label={t('Only me')}
                    disabled={note.visibility !== 'private'}
                    events={{ hover: true, focus: true, touch: true }}
                  >
                    <Badge
                      component="span"
                      variant="light"
                      size="sm"
                      color={note.visibility === 'private' ? 'gray' : 'medical'}
                      className="clinical-status"
                      tabIndex={note.visibility === 'private' ? 0 : undefined}
                    >
                      {t(note.visibility === 'private' ? 'Private' : 'Clinical')}
                    </Badge>
                  </Tooltip>
                </Group>
                {writable && (
                  <Group gap={4} wrap="nowrap">
                    <IconAction
                      label={t('Add attachment')}
                      variant="subtle"
                      color="gray"
                      size={32}
                      onClick={() => setAction({ type: 'upload', note })}
                    >
                      <Paperclip size={16} strokeWidth={iconStroke} aria-hidden="true" />
                    </IconAction>
                    <IconAction
                      label={t('Edit note')}
                      variant="subtle"
                      color="gray"
                      size={32}
                      onClick={() => setAction({ type: 'edit', note })}
                    >
                      <Pencil size={16} strokeWidth={iconStroke} aria-hidden="true" />
                    </IconAction>
                    <IconAction
                      label={t('Delete note')}
                      variant="subtle"
                      color="red"
                      size={32}
                      onClick={() => setAction({ type: 'delete', note })}
                    >
                      <Trash2 size={16} strokeWidth={iconStroke} aria-hidden="true" />
                    </IconAction>
                  </Group>
                )}
              </Group>
              {note.text && (
                <Text size="sm" className="patient-note">
                  {note.text}
                </Text>
              )}
              {note.attachments.length > 0 && (
                <ul className="patient-clinical-list">
                  {note.attachments.map(file => (
                    <li key={file.id}>
                      <Group gap="xs" wrap="nowrap" align="center">
                        <Anchor
                          href={api.attachmentUrl(workspaceId, cardId, note.id, file.id)}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ overflowWrap: 'anywhere' }}
                        >
                          {file.fileName}
                        </Anchor>
                        {writable && (
                          <Group gap={2} wrap="nowrap">
                            <IconAction
                              label={t('Replace attachment')}
                              variant="subtle"
                              color="gray"
                              size={28}
                              onClick={() => setAction({ type: 'upload', note, file })}
                            >
                              <RefreshCw size={14} strokeWidth={iconStroke} aria-hidden="true" />
                            </IconAction>
                            <IconAction
                              label={t('Delete attachment')}
                              variant="subtle"
                              color="red"
                              size={28}
                              onClick={() => setAction({ type: 'delete-file', note, file })}
                            >
                              <Trash2 size={14} strokeWidth={iconStroke} aria-hidden="true" />
                            </IconAction>
                          </Group>
                        )}
                      </Group>
                    </li>
                  ))}
                </ul>
              )}
            </Stack>
          </Paper>
        ))
      ) : (
        <Text size="sm" c="dimmed">
          {t(emptyMessage)}
        </Text>
      )}
      {action?.type === 'edit' && (
        <EditorDialog title={action.note ? 'Edit note' : 'Add note'} onClose={close}>
          <EditorForm
            save={fields => saveNote(fields, action.note)}
            onCancel={close}
            requireChanges={Boolean(action.note)}
          >
            <NativeSelect
              name="visibility"
              label={t('Note visibility')}
              defaultValue={action.note?.visibility ?? 'clinical'}
              data={[
                { value: 'clinical', label: t('Clinical') },
                { value: 'private', label: t('Private') },
              ]}
            />
            <Textarea
              name="text"
              label={t('Note')}
              defaultValue={action.note?.text ?? ''}
              required={!action.note?.attachments.length}
              autosize
              minRows={3}
            />
          </EditorForm>
        </EditorDialog>
      )}
      {action?.type === 'delete' && (
        <ConfirmDelete
          title="Delete note"
          onClose={close}
          remove={async () => {
            await api.deleteNote(workspaceId, cardId, action.note.id)
            await refresh()
          }}
        />
      )}
      {action?.type === 'upload' && (
        <FileForm
          action={action}
          close={close}
          save={async file => {
            await api.uploadFile(workspaceId, cardId, action.note.id, file, action.file?.id)
            await refresh()
          }}
        />
      )}
      {action?.type === 'delete-file' && (
        <ConfirmDelete
          title="Delete attachment"
          onClose={close}
          remove={async () => {
            await api.deleteFile(workspaceId, cardId, action.note.id, action.file.id)
            await refresh()
          }}
        />
      )}
    </Stack>
  )
}
