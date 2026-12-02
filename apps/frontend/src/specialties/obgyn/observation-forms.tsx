import {
  Autocomplete,
  Button,
  Checkbox,
  Group,
  NativeSelect,
  Paper,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { DeliveryWrite, PatientDetail } from '../../api/client'
import { DateField } from '../../date-field'
import { decimal, EditorDialog, EditorForm, FormValidationError, integer, nullable } from '../../editor'
import { number } from '../../i18n'
import {
  commonObservationFields,
  GeneralObservationEditor,
  ObservationDialog,
  type ObservationEditorProps,
} from '../../patients/observation-dialog'
import { deliveryMethods, type Pregnancy, statusLabels } from '../../patients/patient-format'
import { localizedLabel, useReferences } from '../../references/reference-helpers'
import { FieldHelp } from '../../ui/field-help'
import { IntegerInput } from '../../ui/integer-input'

const pregnancyStatuses = ['active', 'delivered', 'transferred', 'dropped', 'terminated'] as const
const maxFetusCount = 10

function suggestedPreviousCesareans(patient: PatientDetail) {
  const previous = [...patient.current, ...patient.history]
    .filter((item): item is Pregnancy => item.caseType === 'pregnancy')
    .sort((left, right) =>
      (right.outcomeDate ?? right.regDate ?? '').localeCompare(left.outcomeDate ?? left.regDate ?? ''),
    )[0]
  if (!previous) return null
  if (previous.deliveryOutcome?.method && previous.deliveryOutcome.method !== 'vaginal')
    return (previous.previousCsCount ?? 0) + 1
  return previous.previousCsCount
}

function PregnancyObservationEditor({ item, patient, close, save }: ObservationEditorProps) {
  const { t } = useTranslation()
  const pregnancy = item?.caseType === 'pregnancy' ? item : undefined
  const previousCs = pregnancy ? null : suggestedPreviousCesareans(patient)
  const [status, setStatus] = useState<Pregnancy['status']>(pregnancy?.status ?? 'active')
  const [regWeeks, setRegWeeks] = useState(
    pregnancy?.regWeeks === null || pregnancy?.regWeeks === undefined ? '' : String(pregnancy.regWeeks),
  )
  const [regDays, setRegDays] = useState(
    pregnancy?.regDays === null || pregnancy?.regDays === undefined ? '' : String(pregnancy.regDays),
  )
  const [fetusCount, setFetusCount] = useState(String(pregnancy?.fetusCount ?? 1))
  const lastFetusCount = useRef(pregnancy?.fetusCount ?? 1)
  const [highRisk, setHighRisk] = useState(pregnancy?.highRisk ?? false)
  const changedRiskManually = useRef(false)
  const [twinType, setTwinType] = useState<NonNullable<Pregnancy['twinType']> | ''>(pregnancy?.twinType ?? '')
  const [conjoinedTwins, setConjoinedTwins] = useState(pregnancy?.conjoinedTwins ?? false)
  const [chorionCount, setChorionCount] = useState(
    pregnancy?.chorionCount === null || pregnancy?.chorionCount === undefined ? '' : String(pregnancy.chorionCount),
  )

  const gestationInvalid = Boolean(regDays.trim() && !regWeeks.trim())
  const chorionInvalid = Boolean(chorionCount.trim() && fetusCount.trim() && Number(chorionCount) > Number(fetusCount))
  const isTwin = Number(fetusCount) === 2
  const willRemoveTmk =
    !highRisk && pregnancy?.events.some(event => event.source === 'system' && event.eventType === 'tmk')

  function changeFetusCount(next: string) {
    const count = Number(next)
    if (Number.isInteger(count) && count >= 1 && count <= maxFetusCount) {
      if (count >= 2 && lastFetusCount.current < 2 && !changedRiskManually.current) setHighRisk(true)
      if (count !== 2) {
        setTwinType('')
        setConjoinedTwins(false)
      }
      lastFetusCount.current = count
    }
    setFetusCount(next)
  }

  function changeTwinType(next: typeof twinType) {
    setTwinType(next)
    if (next) setChorionCount(next === 'dcda' ? '2' : '1')
    if (next !== 'mcma') setConjoinedTwins(false)
  }

  function submit(fields: FormData) {
    const outcomeDate = status === 'active' || status === 'delivered' ? undefined : nullable(fields, 'outcomeDate')
    const date = nullable(fields, 'deliveryDate')
    const deliveryDate = status === 'delivered' && (date || pregnancy?.deliveryOutcome?.date) ? date : undefined
    const referenceWeeks = integer(fields, 'referenceWeeks')
    const referenceDays = integer(fields, 'referenceDays')
    const referenceDate = nullable(fields, 'gestationSourceDate')
    const sourceNote = nullable(fields, 'gestationSourceNote')
    if (referenceWeeks === null && (referenceDays !== null || referenceDate || sourceNote)) {
      throw new FormValidationError('Enter weeks for the gestation from records.')
    }
    const existingReference = pregnancy?.referenceGestation
    const referenceChanged =
      referenceWeeks !== (existingReference?.weeks ?? null) ||
      referenceDays !== (existingReference?.days ?? null) ||
      referenceDate !== (existingReference?.date ?? null) ||
      sourceNote !== (existingReference?.sourceNote ?? null)
    return save({
      ...commonObservationFields(fields),
      caseType: 'pregnancy',
      status,
      outcomeDate,
      regDate: nullable(fields, 'regDate'),
      regWeeks: integer(fields, 'regWeeks'),
      regDays: integer(fields, 'regDays'),
      fetusCount: integer(fields, 'fetusCount') ?? 1,
      chorionCount: integer(fields, 'chorionCount'),
      twinType: twinType || null,
      conjoinedTwins,
      deliveryDate,
      previousCsCount: integer(fields, 'previousCsCount'),
      ...(referenceChanged && {
        referenceGestation:
          referenceWeeks === null
            ? null
            : {
                weeks: referenceWeeks,
                days: referenceDays ?? 0,
                date: referenceDate ?? undefined,
                sourceNote: sourceNote ?? undefined,
              },
      }),
      highRisk,
    })
  }

  return (
    <ObservationDialog
      item={item}
      close={close}
      submit={submit}
      extraDirty={Boolean(
        pregnancy &&
          (status !== pregnancy.status ||
            highRisk !== pregnancy.highRisk ||
            twinType !== (pregnancy.twinType ?? '') ||
            conjoinedTwins !== pregnancy.conjoinedTwins),
      )}
      saveDisabled={gestationInvalid || chorionInvalid}
    >
      <NativeSelect
        label={t('Status')}
        value={status}
        data={pregnancyStatuses.map(val => ({ value: val, label: t(statusLabels[val]) }))}
        onChange={event => setStatus(event.currentTarget.value as Pregnancy['status'])}
      />
      {status === 'delivered' && (
        <DateField
          name="deliveryDate"
          label={t('Delivery date')}
          defaultValue={pregnancy?.deliveryOutcome?.date ?? ''}
        />
      )}
      {status !== 'active' && status !== 'delivered' && (
        <DateField
          name="outcomeDate"
          label={t('Outcome date')}
          defaultValue={pregnancy?.status !== 'delivered' ? (pregnancy?.outcomeDate ?? '') : ''}
        />
      )}
      <DateField name="regDate" label={t('Registration date')} defaultValue={pregnancy?.regDate ?? ''} />
      <SimpleGrid cols={2}>
        <IntegerInput
          name="regWeeks"
          min={0}
          max={45}
          label={t('Registration weeks')}
          value={regWeeks}
          error={gestationInvalid ? t('Enter weeks when days are specified.') : undefined}
          onValueChange={setRegWeeks}
        />
        <IntegerInput
          name="regDays"
          min={0}
          max={6}
          label={t('Registration days')}
          value={regDays}
          onValueChange={setRegDays}
        />
        <IntegerInput
          name="fetusCount"
          min={1}
          max={maxFetusCount}
          label={t('Fetus count')}
          value={fetusCount}
          error={
            Number(fetusCount) > maxFetusCount
              ? t('Enter no more than {{count}} fetuses.', { count: maxFetusCount })
              : undefined
          }
          onValueChange={changeFetusCount}
          required
        />
        <IntegerInput
          name="chorionCount"
          min={1}
          max={Math.min(Math.max(Number(fetusCount), 1), maxFetusCount)}
          label={t('Chorion count')}
          value={chorionCount}
          error={chorionInvalid ? t('Chorion count cannot exceed fetus count.') : undefined}
          onValueChange={setChorionCount}
        />
      </SimpleGrid>
      {Number(fetusCount) > 5 && Number(fetusCount) <= maxFetusCount && (
        <Text size="sm" c="orange" role="status">
          {t('Check the number of fetuses.')}
        </Text>
      )}
      {isTwin && (
        <>
          <NativeSelect
            label={t('Twin pregnancy type')}
            value={twinType}
            data={[
              { value: '', label: t('Unknown') },
              { value: 'dcda', label: t('Dichorionic diamniotic (DCDA)') },
              { value: 'mcda', label: t('Monochorionic diamniotic (MCDA)') },
              { value: 'mcma', label: t('Monochorionic monoamniotic (MCMA)') },
            ]}
            onChange={event => changeTwinType(event.currentTarget.value as typeof twinType)}
          />
          <Checkbox
            label={t('Conjoined twins')}
            checked={conjoinedTwins}
            onChange={event => {
              if (event.currentTarget.checked) changeTwinType('mcma')
              setConjoinedTwins(event.currentTarget.checked)
            }}
          />
        </>
      )}
      <IntegerInput
        name="previousCsCount"
        min={0}
        max={32767}
        label={t('Previous cesareans')}
        defaultValue={(pregnancy ? pregnancy.previousCsCount : previousCs) ?? ''}
      />
      <Group gap="xs" align="center">
        <Switch
          name="highRisk"
          label={t('High risk')}
          checked={highRisk}
          onChange={event => {
            changedRiskManually.current = true
            setHighRisk(event.currentTarget.checked)
          }}
        />
        <FieldHelp label={t('High risk')}>
          {t(
            'With high risk enabled and registration data entered, the journal calculates a telemedicine target at 34 weeks.',
          )}
        </FieldHelp>
      </Group>
      {willRemoveTmk && (
        <Text size="sm" c="orange" role="status">
          {t('Saving will remove the calculated telemedicine target.')}
        </Text>
      )}
      <Paper component="fieldset" withBorder p="sm" radius="md" m={0} miw={0}>
        <Text component="legend" size="sm" fw={600}>
          {t('Gestation from records')}
        </Text>
        <Stack gap="sm">
          <DateField
            name="gestationSourceDate"
            label={t('Source document date')}
            defaultValue={pregnancy?.referenceGestation?.date ?? ''}
          />
          <SimpleGrid cols={2}>
            <IntegerInput
              name="referenceWeeks"
              label={t('Weeks')}
              min={0}
              max={45}
              defaultValue={pregnancy?.referenceGestation?.weeks ?? ''}
            />
            <IntegerInput
              name="referenceDays"
              label={t('Days')}
              min={0}
              max={6}
              defaultValue={pregnancy?.referenceGestation?.days ?? ''}
            />
          </SimpleGrid>
          <Textarea
            name="gestationSourceNote"
            label={t('Source comment')}
            defaultValue={pregnancy?.referenceGestation?.sourceNote ?? ''}
            autosize
          />
        </Stack>
      </Paper>
    </ObservationDialog>
  )
}

export function ObgynObservationEditor(props: ObservationEditorProps) {
  return (props.item?.caseType ?? props.defaultType) === 'pregnancy' ? (
    <PregnancyObservationEditor {...props} />
  ) : (
    <GeneralObservationEditor {...props} />
  )
}

type Newborn = NonNullable<DeliveryWrite['newborns']>[number]

export function DeliveryForm({
  workspaceId,
  item,
  close,
  save,
}: {
  workspaceId: string
  item: Pregnancy
  close: () => void
  save: (input: DeliveryWrite) => Promise<unknown>
}) {
  const { t, i18n } = useTranslation()
  const references = useReferences(workspaceId)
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
          <IntegerInput
            ref={weeksRef}
            name="weeks"
            label={t('Weeks')}
            min={0}
            max={45}
            value={weeks}
            error={gestationInvalid || weeksError ? t(weeksError ?? 'Enter weeks when days are specified.') : undefined}
            onValueChange={next => {
              setWeeks(next)
              if (weeksError && (next.trim() || !days.trim())) setWeeksError(null)
            }}
            onBlur={() => validateGestationPair(weeks, days)}
          />
          <IntegerInput
            name="days"
            label={t('Days')}
            min={0}
            max={6}
            value={days}
            onValueChange={next => {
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
                <IntegerInput
                  name={`${id}-weight`}
                  label={t('Weight (g)')}
                  min={1}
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
