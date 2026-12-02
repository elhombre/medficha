import {
  Alert,
  Autocomplete,
  Button,
  Checkbox,
  Group,
  NativeSelect,
  Paper,
  SimpleGrid,
  Stack,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { DeliveryWrite, DiagnosisWrite, EventWrite, ObservationWrite, ReferenceEntry } from '../api/client'
import { DateField } from '../date-field'
import { decimal, EditorDialog, EditorForm, FormValidationError, integer, nullable, tags, value } from '../editor'
import { number } from '../i18n'
import {
  isDiagnosisDefinition,
  isEventTypeDefinition,
  isSchoolLessonCode,
  localizedLabel,
  useReferences,
} from '../references/reference-helpers'
import { LoadingState } from '../ui/loading-state'
import {
  type Diagnosis,
  deliveryMethods,
  type Event,
  eventStatuses,
  type Observation,
  type Pregnancy,
  statusLabels,
} from './patient-format'

const generalStatuses = ['monitoring', 'no_followup'] as const
const pregnancyStatuses = ['active', 'delivered', 'transferred', 'dropped', 'terminated'] as const

export function ObservationForm({
  item,
  type,
  previousCs,
  close,
  save,
}: {
  item?: Observation
  type: Observation['caseType']
  previousCs: number | null
  close: () => void
  save: (input: ObservationWrite) => Promise<unknown>
}) {
  const { t } = useTranslation()
  const [caseType, setCaseType] = useState(item?.caseType ?? type)
  const pregnancy = item?.caseType === 'pregnancy' ? item : undefined
  const [status, setStatus] = useState<Pregnancy['status']>(pregnancy?.status ?? 'active')
  const [regWeeks, setRegWeeks] = useState(
    pregnancy?.regWeeks === null || pregnancy?.regWeeks === undefined ? '' : String(pregnancy.regWeeks),
  )
  const [regDays, setRegDays] = useState(
    pregnancy?.regDays === null || pregnancy?.regDays === undefined ? '' : String(pregnancy.regDays),
  )
  const [fetusCount, setFetusCount] = useState(String(pregnancy?.fetusCount ?? 1))
  const [chorionCount, setChorionCount] = useState(
    pregnancy?.chorionCount === null || pregnancy?.chorionCount === undefined ? '' : String(pregnancy.chorionCount),
  )
  const defaultStatus = item?.caseType === 'general' ? item.status : 'monitoring'

  const gestationInvalid = caseType === 'pregnancy' && Boolean(regDays.trim() && !regWeeks.trim())
  const chorionInvalid =
    caseType === 'pregnancy' &&
    Boolean(chorionCount.trim() && fetusCount.trim() && Number(chorionCount) > Number(fetusCount))

  function submit(fields: FormData) {
    const common = { reason: nullable(fields, 'reason'), tags: tags(fields) }
    if (caseType === 'general') {
      return save({ ...common, caseType, status: value(fields, 'generalStatus') as (typeof generalStatuses)[number] })
    }
    const outcomeDate = status === 'active' || status === 'delivered' ? undefined : nullable(fields, 'outcomeDate')
    return save({
      ...common,
      caseType,
      status,
      outcomeDate,
      regDate: nullable(fields, 'regDate'),
      regWeeks: integer(fields, 'regWeeks'),
      regDays: integer(fields, 'regDays'),
      fetusCount: integer(fields, 'fetusCount') ?? 1,
      chorionCount: integer(fields, 'chorionCount'),
      previousCsCount: integer(fields, 'previousCsCount'),
      highRisk: fields.has('highRisk'),
    })
  }

  return (
    <EditorDialog title={item ? 'Edit observation' : 'Add observation'} onClose={close}>
      <EditorForm
        save={submit}
        onCancel={close}
        requireChanges={Boolean(item)}
        extraDirty={Boolean(pregnancy && status !== pregnancy.status)}
        saveDisabled={gestationInvalid || chorionInvalid}
      >
        {!item && (
          <NativeSelect
            label={t('Case type')}
            value={caseType}
            data={[
              { value: 'pregnancy', label: t('Pregnancy') },
              { value: 'general', label: t('General') },
            ]}
            onChange={event => setCaseType(event.currentTarget.value as Observation['caseType'])}
          />
        )}
        {caseType === 'general' ? (
          <NativeSelect
            name="generalStatus"
            label={t('Status')}
            defaultValue={defaultStatus}
            data={generalStatuses.map(val => ({ value: val, label: t(statusLabels[val]) }))}
          />
        ) : (
          <>
            <NativeSelect
              label={t('Status')}
              value={status}
              data={pregnancyStatuses.map(val => ({ value: val, label: t(statusLabels[val]) }))}
              onChange={event => setStatus(event.currentTarget.value as Pregnancy['status'])}
            />
            {status !== 'active' && status !== 'delivered' && (
              <DateField
                name="outcomeDate"
                label={t('Outcome date')}
                defaultValue={pregnancy?.status !== 'delivered' ? (pregnancy?.outcomeDate ?? '') : ''}
              />
            )}
            <DateField name="regDate" label={t('Registration date')} defaultValue={pregnancy?.regDate ?? ''} />
            <SimpleGrid cols={2}>
              <TextInput
                name="regWeeks"
                type="number"
                min={0}
                max={45}
                step={1}
                label={t('Registration weeks')}
                value={regWeeks}
                error={gestationInvalid ? t('Enter weeks when days are specified.') : undefined}
                onChange={event => setRegWeeks(event.currentTarget.value)}
              />
              <TextInput
                name="regDays"
                type="number"
                min={0}
                max={6}
                step={1}
                label={t('Registration days')}
                value={regDays}
                onChange={event => setRegDays(event.currentTarget.value)}
              />
              <TextInput
                name="fetusCount"
                type="number"
                min={1}
                max={2147483647}
                step={1}
                label={t('Fetus count')}
                value={fetusCount}
                onChange={event => setFetusCount(event.currentTarget.value)}
                required
              />
              <TextInput
                name="chorionCount"
                type="number"
                min={1}
                max={2147483647}
                step={1}
                label={t('Chorion count')}
                value={chorionCount}
                error={chorionInvalid ? t('Chorion count cannot exceed fetus count.') : undefined}
                onChange={event => setChorionCount(event.currentTarget.value)}
              />
            </SimpleGrid>
            <TextInput
              name="previousCsCount"
              type="number"
              min={0}
              max={32767}
              step={1}
              label={t('Previous cesareans')}
              defaultValue={(pregnancy ? pregnancy.previousCsCount : previousCs) ?? ''}
            />
            <Checkbox name="highRisk" label={t('High risk')} defaultChecked={pregnancy?.highRisk ?? false} />
          </>
        )}
        <Textarea name="reason" label={t('Reason for visit')} defaultValue={item?.reason ?? ''} autosize />
        <TextInput name="tags" label={t('Tags (comma-separated)')} defaultValue={item?.tags.join(', ') ?? ''} />
      </EditorForm>
    </EditorDialog>
  )
}

type Newborn = NonNullable<DeliveryWrite['newborns']>[number]

export function DeliveryForm({
  item,
  close,
  save,
}: {
  item: Pregnancy
  close: () => void
  save: (input: DeliveryWrite) => Promise<unknown>
}) {
  const { t, i18n } = useTranslation()
  const references = useReferences()
  const outcome = item.deliveryOutcome
  const [weeks, setWeeks] = useState(outcome?.gestation?.weeks === undefined ? '' : String(outcome.gestation.weeks))
  const [days, setDays] = useState(outcome?.gestation?.days === undefined ? '' : String(outcome.gestation.days))
  const [weeksError, setWeeksError] = useState<string | null>(null)
  const weeksRef = useRef<HTMLInputElement>(null)
  const [facility, setFacility] = useState(outcome?.facility ?? '')
  const [newborns, setNewborns] = useState(() =>
    (outcome?.newborns ?? []).map((defaultValue, index) => ({
      id: String(index),
      defaultValue,
    })),
  )

  const facilityOptions = Array.from(
    new Set(
      (references.data ?? [])
        .filter(entry => entry.catalog === 'delivery_facility' && !entry.archived)
        .map(entry => localizedLabel(entry.labels, i18n.language)),
    ),
  )

  function validateGestationPair(nextWeeks: string, nextDays: string) {
    if (nextDays.trim() && !nextWeeks.trim()) {
      setWeeksError('Enter weeks when days are specified.')
      return false
    }
    setWeeksError(null)
    return true
  }

  function submit(fields: FormData) {
    const gestationWeeks = integer(fields, 'weeks')
    const gestationDays = integer(fields, 'days')
    if (gestationWeeks === null && gestationDays !== null) {
      setWeeksError('Enter weeks when days are specified.')
      weeksRef.current?.focus()
      throw new FormValidationError('Enter weeks when days are specified.')
    }
    setWeeksError(null)
    const details: Newborn[] = newborns.map(({ id }) => {
      const scores = nullable(fields, `${id}-apgar`)
      return {
        sex: (nullable(fields, `${id}-sex`) as Newborn['sex']) ?? undefined,
        weightGrams: integer(fields, `${id}-weight`) ?? undefined,
        lengthCm: decimal(fields, `${id}-length`) ?? undefined,
        apgar: scores ? scores.split(',').map(score => Number(score.trim())) : undefined,
      }
    })
    return save({
      date: nullable(fields, 'date') ?? undefined,
      gestation: gestationWeeks === null ? undefined : { weeks: gestationWeeks, days: gestationDays ?? undefined },
      facility: facility.trim() || undefined,
      method: (nullable(fields, 'method') as DeliveryWrite['method']) ?? undefined,
      newborns: details.length ? details : undefined,
      complications: nullable(fields, 'complications') ?? undefined,
      comment: nullable(fields, 'comment') ?? undefined,
    })
  }

  const facilityDirty = facility !== (outcome?.facility ?? '')
  const gestationInvalid = Boolean(days.trim() && !weeks.trim())

  return (
    <EditorDialog title="Edit outcome" onClose={close}>
      <EditorForm
        save={submit}
        onCancel={close}
        requireChanges
        saveDisabled={gestationInvalid}
        extraDirty={
          facilityDirty ||
          JSON.stringify(newborns.map(row => row.defaultValue)) !== JSON.stringify(outcome?.newborns ?? [])
        }
      >
        <DateField name="date" label={t('Delivery date')} defaultValue={outcome?.date ?? ''} />
        <Text size="sm" fw={600}>
          {t('Recorded gestation at outcome')}
        </Text>
        <SimpleGrid cols={2}>
          <TextInput
            ref={weeksRef}
            name="weeks"
            label={t('Weeks')}
            type="number"
            min={0}
            max={45}
            step={1}
            value={weeks}
            error={gestationInvalid || weeksError ? t(weeksError ?? 'Enter weeks when days are specified.') : undefined}
            onChange={event => {
              const next = event.currentTarget.value
              setWeeks(next)
              if (weeksError && (next.trim() || !days.trim())) setWeeksError(null)
            }}
            onBlur={() => validateGestationPair(weeks, days)}
          />
          <TextInput
            name="days"
            label={t('Days')}
            type="number"
            min={0}
            max={6}
            step={1}
            value={days}
            onChange={event => {
              const next = event.currentTarget.value
              setDays(next)
              if (weeksError && !next.trim()) setWeeksError(null)
            }}
            onBlur={() => validateGestationPair(weeks, days)}
          />
        </SimpleGrid>
        <Autocomplete
          name="facility"
          label={t('Facility')}
          value={facility}
          onChange={setFacility}
          data={facilityOptions}
          comboboxProps={{ zIndex: 400 }}
        />
        <NativeSelect
          name="method"
          label={t('Delivery method')}
          defaultValue={outcome?.method ?? ''}
          data={[
            { value: '', label: t('Unknown') },
            ...Object.entries(deliveryMethods).map(([val, label]) => ({ value: val, label: t(label) })),
          ]}
        />
        {newborns.map(({ id, defaultValue }, index) => (
          <Paper withBorder p="sm" key={id}>
            <Stack gap="xs">
              <Group justify="space-between">
                <Text fw={600}>{t('Newborn {{number}}', { number: number(index + 1) })}</Text>
                <Button
                  type="button"
                  color="red"
                  variant="subtle"
                  size="compact-sm"
                  onClick={() => setNewborns(rows => rows.filter(row => row.id !== id))}
                >
                  {t('Remove')}
                </Button>
              </Group>
              <NativeSelect
                name={`${id}-sex`}
                label={t('Sex')}
                defaultValue={defaultValue.sex ?? ''}
                data={[
                  { value: '', label: t('Unknown') },
                  { value: 'female', label: t('Female') },
                  { value: 'male', label: t('Male') },
                ]}
              />
              <SimpleGrid cols={2}>
                <TextInput
                  name={`${id}-weight`}
                  label={t('Weight (g)')}
                  type="number"
                  min={1}
                  step={1}
                  defaultValue={defaultValue.weightGrams ?? ''}
                />
                <TextInput
                  name={`${id}-length`}
                  label={t('Length (cm)')}
                  type="number"
                  min={0.01}
                  step="any"
                  defaultValue={defaultValue.lengthCm ?? ''}
                />
              </SimpleGrid>
              <TextInput
                name={`${id}-apgar`}
                label={t('Apgar scores (comma-separated)')}
                pattern={'(?:10|[0-9])(?: *, *(?:10|[0-9]))*'}
                defaultValue={defaultValue.apgar?.join(', ') ?? ''}
              />
            </Stack>
          </Paper>
        ))}
        <Button
          type="button"
          variant="subtle"
          onClick={() => setNewborns(rows => [...rows, { id: crypto.randomUUID(), defaultValue: {} }])}
        >
          {t('Add newborn')}
        </Button>
        <Textarea
          name="complications"
          label={t('Complications')}
          defaultValue={outcome?.complications ?? ''}
          autosize
        />
        <Textarea name="comment" label={t('Comment')} defaultValue={outcome?.comment ?? ''} autosize />
      </EditorForm>
    </EditorDialog>
  )
}

function diagnosisParameter(diagnosis: Diagnosis) {
  if (diagnosis.code === 'other') return diagnosis.text ?? ''
  if (diagnosis.value !== undefined) {
    return diagnosis.code === 'gdm' && diagnosis.value === 'unspecified' ? '' : diagnosis.value
  }
  if (diagnosis.denominator !== undefined) return String(diagnosis.denominator)
  if (diagnosis.text !== undefined) return diagnosis.text
  return ''
}

type DiagnosisRow = { id: string; code: string; parameter: string; original?: Diagnosis }

function serializeDiagnosis(
  { code, parameter, original }: DiagnosisRow,
  entry: ReferenceEntry | undefined,
): DiagnosisWrite[number] {
  if (original?.code === code && parameter === diagnosisParameter(original)) return original
  if (code === 'other') return { code: 'other', text: parameter }
  const def = entry && isDiagnosisDefinition(entry.definition) ? entry.definition : null
  switch (def?.param) {
    case 'enum':
      return parameter ? { code, value: parameter } : { code }
    case 'ratio':
      return parameter ? { code, denominator: Number(parameter) } : { code }
    case 'text':
      return parameter.trim() ? { code, text: parameter } : { code }
    default:
      return { code }
  }
}

export function DiagnosesForm({
  item,
  close,
  save,
}: {
  item: Observation
  close: () => void
  save: (diagnoses: DiagnosisWrite) => Promise<unknown>
}) {
  const { t, i18n } = useTranslation()
  const references = useReferences()
  const [rows, setRows] = useState<DiagnosisRow[]>(() =>
    item.diagnoses.map((diagnosis, index) => ({
      id: String(index),
      code: diagnosis.code,
      parameter: diagnosisParameter(diagnosis),
      original: diagnosis,
    })),
  )

  const recordedCodes = new Set(item.diagnoses.map(diagnosis => diagnosis.code))
  const allDiagnosisEntries = (references.data ?? []).filter(entry => entry.catalog === 'diagnosis')
  const entryByCode = new Map(allDiagnosisEntries.map(entry => [entry.code, entry]))

  function setRow(id: string, values: Partial<DiagnosisRow>) {
    setRows(current => current.map(row => (row.id === id ? { ...row, ...values } : row)))
  }

  const activeEntries = allDiagnosisEntries.filter(entry => !entry.archived)
  const dictionaryCodes = rows.filter(row => row.code !== 'other').map(row => row.code)
  const available = activeEntries.find(entry => !dictionaryCodes.includes(entry.code))?.code ?? 'other'
  const hasDuplicates = new Set(dictionaryCodes).size !== dictionaryCodes.length
  const hasEmptyOther = rows.some(row => row.code === 'other' && !row.parameter.trim())
  const diagnoses = rows.map(row => serializeDiagnosis(row, entryByCode.get(row.code)))
  const highRiskSuggested =
    item.caseType === 'pregnancy' &&
    !item.highRisk &&
    rows.some(row => {
      const entry = entryByCode.get(row.code)
      return Boolean(entry && isDiagnosisDefinition(entry.definition) && entry.definition.suggestHighRisk)
    })

  return (
    <EditorDialog title="Diagnoses and risk factors" onClose={close}>
      {references.isPending ? (
        <LoadingState label={t('Loading dictionaries')} variant="section" />
      ) : (
        <EditorForm
          save={() => save(diagnoses)}
          onCancel={close}
          requireChanges
          saveDisabled={hasDuplicates || hasEmptyOther}
          extraDirty={JSON.stringify(diagnoses) !== JSON.stringify(item.diagnoses)}
        >
          {rows.map(({ id, code, parameter }) => {
            const changeParameter = (next: string) => setRow(id, { parameter: next })
            const currentEntry = entryByCode.get(code)
            const currentDef =
              currentEntry && isDiagnosisDefinition(currentEntry.definition) ? currentEntry.definition : null
            const rowOptions = [
              ...allDiagnosisEntries
                .filter(entry => !entry.archived || entry.code === code || recordedCodes.has(entry.code))
                .map(entry => ({
                  value: entry.code,
                  label: entry.archived
                    ? `${localizedLabel(entry.labels, i18n.language)} · ${t('Archived')}`
                    : localizedLabel(entry.labels, i18n.language),
                  disabled: entry.code !== code && rows.some(row => row.code === entry.code),
                })),
              { value: 'other', label: t('Other'), disabled: false },
            ]
            return (
              <Paper key={id} p="sm" withBorder>
                <Stack gap="xs">
                  <NativeSelect
                    label={t('Diagnosis')}
                    data={rowOptions}
                    value={code}
                    onChange={event => setRow(id, { code: event.currentTarget.value, parameter: '' })}
                  />
                  {code === 'other' && (
                    <Textarea
                      label={t('Diagnosis text')}
                      required
                      autosize
                      value={parameter}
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
                        ...(parameter && !currentDef.options.some(option => option.value === parameter)
                          ? [{ value: parameter, label: parameter }]
                          : []),
                        ...currentDef.options.map(option => ({
                          value: option.value,
                          label: localizedLabel(option.labels, i18n.language),
                        })),
                      ]}
                      onChange={event => changeParameter(event.currentTarget.value)}
                    />
                  )}
                  {currentDef?.param === 'ratio' && (
                    <TextInput
                      label={
                        currentDef.paramLabel
                          ? localizedLabel(currentDef.paramLabel, i18n.language)
                          : t('Risk denominator')
                      }
                      type="number"
                      min={1}
                      step={1}
                      value={parameter}
                      onChange={event => changeParameter(event.currentTarget.value)}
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
                  <Button
                    type="button"
                    size="compact-sm"
                    color="red"
                    variant="subtle"
                    onClick={() => setRows(current => current.filter(row => row.id !== id))}
                  >
                    {t('Remove')}
                  </Button>
                </Stack>
              </Paper>
            )
          })}
          <Button
            type="button"
            variant="light"
            onClick={() =>
              setRows(current => [...current, { id: crypto.randomUUID(), code: available, parameter: '' }])
            }
          >
            {t('Add diagnosis')}
          </Button>
          {hasDuplicates && <Alert color="orange">{t('Each diagnosis can appear only once.')}</Alert>}
          {highRiskSuggested && <Alert color="orange">{t('Consider flagging this pregnancy as high risk.')}</Alert>}
        </EditorForm>
      )}
    </EditorDialog>
  )
}

export function EventForm({
  observation,
  event,
  close,
  save,
}: {
  observation: Observation
  event?: Event
  close: () => void
  save: (input: EventWrite) => Promise<unknown>
}) {
  const { t, i18n } = useTranslation()
  const references = useReferences()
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
    originalType && (eventTypeByCode.has(originalType) || isSchoolLessonCode(originalType)),
  )
  const initialEventType = originalType && originalIsKnown ? originalType : ''
  const [eventType, setEventType] = useState(initialEventType)
  const [status, setStatus] = useState<Event['status']>(event ? event.status : 'completed')
  const [specialist, setSpecialist] = useState(event?.specialist ?? '')
  const [targetStartDate, setTargetStartDate] = useState<string | null>(event?.targetStartDate ?? null)
  const [targetEndDate, setTargetEndDate] = useState<string | null>(event?.targetEndDate ?? null)
  const [actualStartDate, setActualStartDate] = useState<string | null>(event?.actualStartDate ?? null)
  const [actualEndDate, setActualEndDate] = useState<string | null>(event?.actualEndDate ?? null)

  const isLesson = isSchoolLessonCode(eventType)
  const targetRangeInvalid = !isLesson && Boolean(targetStartDate && targetEndDate && targetEndDate < targetStartDate)
  const actualRangeInvalid = !isLesson && Boolean(actualStartDate && actualEndDate && actualEndDate < actualStartDate)
  const recordedLessons = new Set(
    observation.events
      .filter(item => item.id !== event?.id && isSchoolLessonCode(item.eventType))
      .map(item => item.eventType),
  )

  const availableEventTypes = allEventTypes.filter(entry => {
    if (entry.code === originalType) return true
    if (entry.archived) return false
    if (entry.code === 'estimated_due_date') return false
    const def = isEventTypeDefinition(entry.definition) ? entry.definition : null
    if (def?.caseTypes?.length && !def.caseTypes.includes(observation.caseType)) return false
    if (isSchoolLessonCode(entry.code)) {
      return observation.caseType === 'pregnancy' && !recordedLessons.has(entry.code)
    }
    return true
  })

  function submit(fields: FormData) {
    if (isLesson) {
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
        notes: null,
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
              if (isSchoolLessonCode(selected)) {
                setStatus('completed')
              } else if (!event && ['first_screening_pc', 'kdc_referral', 'tmk'].includes(selected)) {
                setStatus('target')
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
          {isLesson ? (
            <DateField
              name="actualStartDate"
              label={t('Class date')}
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
              <Textarea name="notes" label={t('Comment')} defaultValue={event?.notes ?? ''} autosize />
            </>
          )}
        </EditorForm>
      )}
    </EditorDialog>
  )
}
