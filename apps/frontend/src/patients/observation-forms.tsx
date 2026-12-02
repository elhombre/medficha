import { Alert, Autocomplete, NativeSelect, Paper, SimpleGrid, Text, Textarea, TextInput } from '@mantine/core'
import { Plus, Trash2 } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { DiagnosisWrite, EventWrite, ReferenceEntry, Workspace } from '../api/client'
import { DateField } from '../date-field'
import { EditorDialog, EditorForm, nullable, value } from '../editor'
import {
  isDiagnosisDefinition,
  isEventTypeDefinition,
  localizedLabel,
  useReferences,
} from '../references/reference-helpers'
import { specialtyViews } from '../specialties/profiles'
import { IconAction, iconStroke } from '../ui/icon-action'
import { IntegerInput } from '../ui/integer-input'
import { LoadingState } from '../ui/loading-state'
import { type Diagnosis, type Event, eventStatuses, type Observation } from './patient-format'

function diagnosisParameter(diagnosis: Diagnosis) {
  if (diagnosis.code === 'other') return diagnosis.text ?? ''
  if (diagnosis.value !== undefined) {
    return diagnosis.value === 'unspecified' ? '' : diagnosis.value
  }
  if (diagnosis.denominator !== undefined) return String(diagnosis.denominator)
  if (diagnosis.text !== undefined) return diagnosis.text
  return ''
}

type DiagnosisRow = {
  id: string
  code: string
  parameter: string
  fetusNumber?: number
  custom?: boolean
  original?: Diagnosis
}
const customClarification = '__custom_clarification__'

function serializeDiagnosis(
  { code, parameter, original, fetusNumber, custom }: DiagnosisRow,
  entry: ReferenceEntry | undefined,
): DiagnosisWrite[number] {
  if (
    original?.code === code &&
    parameter === diagnosisParameter(original) &&
    Boolean(custom) === (original.text !== undefined && code !== 'other')
  ) {
    return { ...diagnosisWrite(original), fetusNumber }
  }
  if (code === 'other') return { code: 'other', text: parameter }
  const def = entry && isDiagnosisDefinition(entry.definition) ? entry.definition : null
  switch (def?.param) {
    case 'enum':
      return { code, fetusNumber, ...(parameter.trim() ? (custom ? { text: parameter } : { value: parameter }) : {}) }
    case 'ratio':
      return parameter ? { code, denominator: Number(parameter) } : { code }
    case 'text':
      return parameter.trim() ? { code, text: parameter } : { code }
    default:
      return { code, fetusNumber }
  }
}

function diagnosisWrite({ code, value, denominator, text, fetusNumber }: Diagnosis): DiagnosisWrite[number] {
  return { code, value, denominator, text, fetusNumber }
}

export function DiagnosesForm({
  workspace,
  item,
  close,
  save,
}: {
  workspace: Workspace
  item: Observation
  close: () => void
  save: (diagnoses: DiagnosisWrite) => Promise<unknown>
}) {
  const { t, i18n } = useTranslation()
  const references = useReferences(workspace.id)
  const newDiagnosisRef = useRef<HTMLSelectElement>(null)
  const nextRowId = useRef(item.diagnoses.length)
  const [saving, setSaving] = useState(false)
  const [rows, setRows] = useState<DiagnosisRow[]>(() =>
    item.diagnoses.map((diagnosis, index) => ({
      id: String(index),
      code: diagnosis.code,
      parameter: diagnosisParameter(diagnosis),
      fetusNumber: diagnosis.fetusNumber,
      custom: diagnosis.code !== 'other' && diagnosis.text !== undefined,
      original: diagnosis,
    })),
  )

  const allDiagnosisEntries = (references.data ?? []).filter(entry => entry.catalog === 'diagnosis')
  const entryByCode = new Map(allDiagnosisEntries.map(entry => [entry.code, entry]))
  const collator = new Intl.Collator(i18n.language)
  const byName = (left: { label: string }, right: { label: string }) => collator.compare(left.label, right.label)

  function setRow(id: string, values: Partial<DiagnosisRow>) {
    setRows(current => current.map(row => (row.id === id ? { ...row, ...values } : row)))
  }

  const fetusFindingCodes = specialtyViews[workspace.specialty].fetusFindingCodes
  const activeOptions = allDiagnosisEntries
    .filter(entry => !entry.archived && (item.caseType === 'pregnancy' || !fetusFindingCodes.has(entry.code)))
    .map(entry => ({ value: entry.code, label: localizedLabel(entry.labels, i18n.language) }))
    .sort(byName)
  const activeCodes = new Set(activeOptions.map(option => option.value))
  const dictionaryRows = rows.filter(row => row.code && row.code !== 'other')
  const usedCodes = new Set(dictionaryRows.map(row => row.code))
  const hasUnselected = rows.some(row => !row.code)
  const hasDuplicates =
    new Set(dictionaryRows.map(row => JSON.stringify([row.code, row.fetusNumber]))).size !== dictionaryRows.length
  const hasEmptyOther = rows.some(row => row.code === 'other' && !row.parameter.trim())
  const diagnoses = rows.filter(row => row.code).map(row => serializeDiagnosis(row, entryByCode.get(row.code)))
  const hint = specialtyViews[workspace.specialty].diagnosisHint(
    item,
    rows.map(row => entryByCode.get(row.code)?.definition),
  )

  useLayoutEffect(() => {
    if (!hasUnselected) return
    const select = newDiagnosisRef.current
    select?.focus({ preventScroll: true })
    select?.scrollIntoView({ block: 'nearest' })
  }, [hasUnselected])

  function addDiagnosis() {
    const id = String(nextRowId.current++)
    setRows(current => (current.some(row => !row.code) ? current : [...current, { id, code: '', parameter: '' }]))
  }

  async function saveDiagnoses() {
    setSaving(true)
    try {
      return await save(diagnoses)
    } finally {
      setSaving(false)
    }
  }

  return (
    <EditorDialog
      title="Diagnoses and risk factors"
      onClose={close}
      headerAction={
        <IconAction
          label={t('Add diagnosis')}
          variant="light"
          size={36}
          disabled={references.isPending || hasUnselected || saving}
          onClick={addDiagnosis}
        >
          <Plus size={18} strokeWidth={iconStroke} aria-hidden="true" />
        </IconAction>
      }
    >
      {references.isPending ? (
        <LoadingState label={t('Loading dictionaries')} variant="section" />
      ) : (
        <EditorForm
          save={saveDiagnoses}
          onCancel={close}
          requireChanges
          saveDisabled={hasUnselected || hasDuplicates || hasEmptyOther}
          extraDirty={hasUnselected || JSON.stringify(diagnoses) !== JSON.stringify(item.diagnoses.map(diagnosisWrite))}
        >
          {rows.map(({ id, code, parameter, original, fetusNumber, custom }) => {
            const changeParameter = (next: string) => setRow(id, { parameter: next })
            const currentEntry = entryByCode.get(code)
            const currentDef =
              currentEntry && !currentEntry.archived && isDiagnosisDefinition(currentEntry.definition)
                ? currentEntry.definition
                : null
            const archived = Boolean(code && code !== 'other' && (!currentEntry || currentEntry.archived))
            const labels = (currentEntry ?? original?.reference)?.labels
            const options =
              code && code !== 'other' && !activeCodes.has(code)
                ? [
                    ...activeOptions,
                    { value: code, label: labels ? localizedLabel(labels, i18n.language) : code },
                  ].sort(byName)
                : activeOptions
            const rowOptions = [
              { value: '', label: t('Choose a diagnosis'), disabled: true },
              ...options.map(option => ({
                ...option,
                disabled: option.value !== code && !fetusFindingCodes.has(option.value) && usedCodes.has(option.value),
              })),
              { value: 'other', label: t('Other') },
            ]
            return (
              <Paper key={id} p="sm" withBorder>
                <div className="diagnosis-fields">
                  <NativeSelect
                    ref={code ? undefined : newDiagnosisRef}
                    label={t('Clinical entry')}
                    data={rowOptions}
                    value={code}
                    onChange={event =>
                      setRow(id, {
                        code: event.currentTarget.value,
                        parameter: '',
                        fetusNumber: undefined,
                        custom: false,
                      })
                    }
                  />
                  <IconAction
                    className="diagnosis-remove-action"
                    label={t('Remove diagnosis')}
                    color="red"
                    size={36}
                    onClick={() => setRows(current => current.filter(row => row.id !== id))}
                  >
                    <Trash2 size={18} strokeWidth={iconStroke} aria-hidden="true" />
                  </IconAction>
                  {!archived &&
                    item.caseType === 'pregnancy' &&
                    (item.fetusCount > 1 || fetusNumber !== undefined) &&
                    fetusFindingCodes.has(code) &&
                    (item.fetusCount <= 12 ? (
                      <NativeSelect
                        label={t('Fetus')}
                        value={fetusNumber?.toString() ?? ''}
                        data={[
                          { value: '', label: t('Not specified') },
                          ...Array.from({ length: item.fetusCount }, (_, i) => ({
                            value: String(i + 1),
                            label: t('Fetus {{number}}', { number: i + 1 }),
                          })),
                        ]}
                        onChange={event => setRow(id, { fetusNumber: Number(event.currentTarget.value) || undefined })}
                      />
                    ) : (
                      <IntegerInput
                        label={t('Fetus')}
                        min={1}
                        max={item.fetusCount}
                        value={fetusNumber ?? ''}
                        onValueChange={value => setRow(id, { fetusNumber: Number(value) || undefined })}
                      />
                    ))}
                  {archived && parameter && (
                    <Text size="sm" c="dimmed">
                      {parameter}
                    </Text>
                  )}
                  {code === 'other' && (
                    <Textarea
                      label={t('Diagnosis text')}
                      required
                      autosize
                      value={custom ? customClarification : parameter}
                      onChange={event => changeParameter(event.currentTarget.value)}
                    />
                  )}
                  {currentDef?.param === 'enum' && currentDef.options && (
                    <NativeSelect
                      label={
                        currentDef.paramLabel
                          ? localizedLabel(currentDef.paramLabel, i18n.language)
                          : t('Parameter value')
                      }
                      value={parameter}
                      data={[
                        { value: '', label: t('Unknown') },
                        ...(!custom && parameter && !currentDef.options.some(option => option.value === parameter)
                          ? [{ value: parameter, label: parameter }]
                          : []),
                        ...currentDef.options.map(option => ({
                          value: option.value,
                          label: localizedLabel(option.labels, i18n.language),
                        })),
                        { value: customClarification, label: t('Other clarification') },
                      ]}
                      onChange={event => {
                        const next = event.currentTarget.value
                        setRow(id, {
                          custom: next === customClarification,
                          parameter: next === customClarification ? '' : next,
                        })
                      }}
                    />
                  )}
                  {currentDef?.param === 'enum' && custom && (
                    <Textarea
                      label={t('Parameter details')}
                      value={parameter}
                      onChange={event => changeParameter(event.currentTarget.value)}
                    />
                  )}
                  {currentDef?.param === 'ratio' && (
                    <IntegerInput
                      label={
                        currentDef.paramLabel
                          ? localizedLabel(currentDef.paramLabel, i18n.language)
                          : t('Risk denominator')
                      }
                      min={1}
                      value={parameter}
                      onValueChange={changeParameter}
                    />
                  )}
                  {currentDef?.param === 'text' && (
                    <Textarea
                      label={
                        currentDef.paramLabel
                          ? localizedLabel(currentDef.paramLabel, i18n.language)
                          : t('Parameter details')
                      }
                      autosize
                      value={parameter}
                      onChange={event => changeParameter(event.currentTarget.value)}
                    />
                  )}
                </div>
              </Paper>
            )
          })}
          {hasDuplicates && (
            <Alert color="orange">{t('Each diagnosis can appear only once for the same fetus or observation.')}</Alert>
          )}
          {hint && <Alert color="orange">{t(hint)}</Alert>}
        </EditorForm>
      )}
    </EditorDialog>
  )
}

export function EventForm({
  workspace,
  observation,
  event,
  close,
  save,
}: {
  workspace: Workspace
  observation: Observation
  event?: Event
  close: () => void
  save: (input: EventWrite) => Promise<unknown>
}) {
  const { t, i18n } = useTranslation()
  const references = useReferences(workspace.id)
  const rules = specialtyViews[workspace.specialty].events
  const allEventTypes = (references.data ?? []).filter(entry => entry.catalog === 'event_type')
  const eventTypeByCode = new Map(allEventTypes.map(entry => [entry.code, entry]))
  const specialistOptions = Array.from(
    new Set(
      (references.data ?? [])
        .filter(entry => entry.catalog === 'specialist' && !entry.archived)
        .map(entry => localizedLabel(entry.labels, i18n.language)),
    ),
  )

  const originalType = event?.eventType
  const originalIsKnown = Boolean(
    originalType && (eventTypeByCode.has(originalType) || rules.attendanceOnly(originalType)),
  )
  const initialEventType = originalType && originalIsKnown ? originalType : ''
  const [eventType, setEventType] = useState(initialEventType)
  const [status, setStatus] = useState<Event['status']>(event ? event.status : 'completed')
  const [specialist, setSpecialist] = useState(event?.specialist ?? '')
  const [targetStartDate, setTargetStartDate] = useState<string | null>(event?.targetStartDate ?? null)
  const [targetEndDate, setTargetEndDate] = useState<string | null>(event?.targetEndDate ?? null)
  const [actualStartDate, setActualStartDate] = useState<string | null>(event?.actualStartDate ?? null)
  const [actualEndDate, setActualEndDate] = useState<string | null>(event?.actualEndDate ?? null)

  const attendance = rules.attendanceOnly(eventType)
  const targetRangeInvalid = !attendance && Boolean(targetStartDate && targetEndDate && targetEndDate < targetStartDate)
  const actualRangeInvalid = !attendance && Boolean(actualStartDate && actualEndDate && actualEndDate < actualStartDate)

  const availableEventTypes = allEventTypes.filter(entry => {
    if (entry.code === originalType) return true
    if (entry.archived) return false
    const def = isEventTypeDefinition(entry.definition) ? entry.definition : null
    if (def?.caseTypes?.length && !def.caseTypes.includes(observation.caseType)) return false
    return rules.canAdd(entry.code, observation)
  })

  function submit(fields: FormData) {
    if (attendance) {
      return save({
        eventType,
        status: 'completed',
        referralDate: null,
        targetStartDate: null,
        targetEndDate: null,
        scheduledDate: null,
        scheduledTime: null,
        actualStartDate: nullable(fields, 'actualStartDate'),
        actualEndDate: null,
        notes: nullable(fields, 'notes'),
        result: null,
        specialist: null,
      })
    }
    return save({
      eventType: eventType || value(fields, 'custom'),
      status,
      referenceDate:
        nullable(fields, 'referenceDate') === (event?.referenceDate ?? null)
          ? undefined
          : nullable(fields, 'referenceDate'),
      referralDate: nullable(fields, 'referralDate'),
      targetStartDate: nullable(fields, 'targetStartDate'),
      targetEndDate: nullable(fields, 'targetEndDate'),
      scheduledDate: nullable(fields, 'scheduledDate'),
      scheduledTime: nullable(fields, 'scheduledTime'),
      actualStartDate: nullable(fields, 'actualStartDate'),
      actualEndDate: nullable(fields, 'actualEndDate'),
      notes: nullable(fields, 'notes'),
      result: nullable(fields, 'result'),
      specialist: specialist.trim() || null,
    })
  }

  return (
    <EditorDialog title={event ? 'Edit event' : 'Add event'} onClose={close}>
      {references.isPending ? (
        <LoadingState label={t('Loading dictionaries')} variant="section" />
      ) : (
        <EditorForm
          save={submit}
          onCancel={close}
          requireChanges={Boolean(event)}
          saveDisabled={targetRangeInvalid || actualRangeInvalid}
          extraDirty={Boolean(
            event &&
              (eventType !== initialEventType ||
                status !== event.status ||
                specialist !== (event.specialist ?? '') ||
                targetStartDate !== (event.targetStartDate ?? null) ||
                targetEndDate !== (event.targetEndDate ?? null) ||
                actualStartDate !== (event.actualStartDate ?? null) ||
                actualEndDate !== (event.actualEndDate ?? null)),
          )}
        >
          <NativeSelect
            label={t('Event type')}
            value={eventType}
            onChange={change => {
              const selected = change.currentTarget.value
              setEventType(selected)
              if (rules.attendanceOnly(selected)) {
                setStatus('completed')
              } else if (!event) {
                setStatus(rules.defaultStatus(selected))
              }
            }}
            data={[
              { value: '', label: t('Custom event') },
              ...availableEventTypes.map(entry => ({
                value: entry.code,
                label: entry.archived
                  ? `${localizedLabel(entry.labels, i18n.language)} · ${t('Archived')}`
                  : localizedLabel(entry.labels, i18n.language),
              })),
            ]}
          />
          {attendance ? (
            <DateField
              name="actualStartDate"
              label={t(rules.attendanceDateLabel)}
              value={actualStartDate}
              onChange={setActualStartDate}
              required
            />
          ) : (
            <>
              {!eventType && (
                <TextInput
                  name="custom"
                  label={t('Event name')}
                  defaultValue={originalType ?? ''}
                  maxLength={200}
                  required
                />
              )}
              <NativeSelect
                label={t('Status')}
                value={status ?? ''}
                onChange={change => setStatus((change.currentTarget.value || null) as Event['status'])}
                data={[
                  { value: '', label: t('Unknown') },
                  ...Object.entries(eventStatuses).map(([val, label]) => ({ value: val, label: t(label) })),
                ]}
              />
              {event?.referenceDate && (
                <DateField name="referenceDate" label={t('Reference date')} defaultValue={event.referenceDate} />
              )}
              <DateField name="referralDate" label={t('Referral date')} defaultValue={event?.referralDate ?? ''} />
              <SimpleGrid cols={2}>
                <DateField
                  name="targetStartDate"
                  label={t('Target start')}
                  value={targetStartDate}
                  onChange={setTargetStartDate}
                />
                <DateField
                  name="targetEndDate"
                  label={t('Target end')}
                  value={targetEndDate}
                  onChange={setTargetEndDate}
                  error={targetRangeInvalid ? t('End date cannot be earlier than start date.') : undefined}
                />
                <DateField
                  name="scheduledDate"
                  label={t('Appointment date')}
                  defaultValue={event?.scheduledDate ?? ''}
                  onChange={date => {
                    if (date && (!status || status === 'target')) setStatus('scheduled')
                  }}
                />
                <TextInput
                  name="scheduledTime"
                  label={t('Appointment time')}
                  type="time"
                  step={1}
                  defaultValue={event?.scheduledTime ?? ''}
                />
                <DateField
                  name="actualStartDate"
                  label={t('Actual start')}
                  value={actualStartDate}
                  onChange={setActualStartDate}
                />
                <DateField
                  name="actualEndDate"
                  label={t('Actual end')}
                  value={actualEndDate}
                  onChange={setActualEndDate}
                  error={actualRangeInvalid ? t('End date cannot be earlier than start date.') : undefined}
                />
              </SimpleGrid>
              <Autocomplete
                name="specialist"
                label={t('Specialist')}
                value={specialist}
                onChange={setSpecialist}
                data={specialistOptions}
                comboboxProps={{ zIndex: 400 }}
              />
              <Textarea name="result" label={t('Outcome details')} defaultValue={event?.result ?? ''} autosize />
            </>
          )}
          <Textarea name="notes" label={t('Comment')} defaultValue={event?.notes ?? ''} autosize />
        </EditorForm>
      )}
    </EditorDialog>
  )
}
