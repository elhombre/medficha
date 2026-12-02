import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Group,
  NativeSelect,
  Paper,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from '@mantine/core'
import { useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  api,
  type ReferenceCatalog,
  type ReferenceCreateInput,
  type ReferenceEntry,
  type ReferenceUpdateInput,
} from '../api/client'
import { EditorDialog, EditorForm, FormValidationError, integer, nullable, value } from '../editor'
import { isSchoolLessonCode } from '../specialties/obgyn/events'
import { FieldHelp } from '../ui/field-help'
import { IconAction, iconStroke } from '../ui/icon-action'
import { IntegerInput } from '../ui/integer-input'
import { LoadingState } from '../ui/loading-state'
import {
  type DiagnosisDefinition,
  isDiagnosisDefinition,
  isEventTypeDefinition,
  localizedLabel,
  referencesKey,
  useReferences,
} from './reference-helpers'

const catalogLabels: Record<ReferenceCatalog, string> = {
  diagnosis: 'Diagnoses and risk factors',
  event_type: 'Event types',
  delivery_facility: 'Delivery facilities',
  specialist: 'Specialist profiles',
}

const paramLabels: Record<DiagnosisDefinition['param'], string> = {
  none: 'No parameter',
  enum: 'List of options',
  ratio: 'Ratio (1:N)',
  text: 'Free text',
}

const findingKindLabels: Record<NonNullable<ReferenceEntry['findingKind']>, string> = {
  diagnosis: 'Diagnosis',
  risk: 'Risk factor',
  result: 'Test result',
  history: 'Medical history',
  finding: 'Clinical finding',
}

type OptionDraft = { id: string; value: string; en: string; ru: string }

function ReferenceFormDialog({
  catalog,
  existing,
  onClose,
}: {
  catalog: ReferenceCatalog
  existing: ReferenceEntry | null
  onClose: () => void
}) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const initialDiagDef = existing && isDiagnosisDefinition(existing.definition) ? existing.definition : null
  const initialEventDef = existing && isEventTypeDefinition(existing.definition) ? existing.definition : null

  const [code, setCode] = useState(existing?.code ?? '')
  const [param, setParam] = useState<DiagnosisDefinition['param']>(initialDiagDef?.param ?? 'none')
  const [paramLabelRu, setParamLabelRu] = useState(initialDiagDef?.paramLabel?.ru ?? '')
  const [paramLabelEn, setParamLabelEn] = useState(initialDiagDef?.paramLabel?.en ?? '')
  const [options, setOptions] = useState<OptionDraft[]>(() =>
    (initialDiagDef?.options ?? []).map((opt, index) => ({
      id: String(index),
      value: opt.value,
      en: opt.labels.en,
      ru: opt.labels.ru,
    })),
  )
  const [suggestHighRisk, setSuggestHighRisk] = useState(Boolean(initialDiagDef?.suggestHighRisk))
  const [findingKind, setFindingKind] = useState(existing?.findingKind ?? 'diagnosis')
  const [availableInObgyn, setAvailableInObgyn] = useState(existing ? existing.specialties.includes('obgyn') : true)
  const [caseTypes, setCaseTypes] = useState<('pregnancy' | 'general')[]>(
    initialEventDef?.caseTypes ?? ['pregnancy', 'general'],
  )

  const isSchoolLesson = Boolean(existing && existing.catalog === 'event_type' && isSchoolLessonCode(existing.code))
  const codeReserved = !existing && catalog === 'diagnosis' && code.trim() === 'other'
  const paramLabelMismatch =
    catalog === 'diagnosis' && param !== 'none' && Boolean(paramLabelRu.trim()) !== Boolean(paramLabelEn.trim())
  const cleanedOptions = options.map(opt => ({
    value: opt.value.trim(),
    en: opt.en.trim(),
    ru: opt.ru.trim(),
  }))
  const enumEmpty =
    catalog === 'diagnosis' &&
    param === 'enum' &&
    (!cleanedOptions.length || cleanedOptions.some(opt => !opt.value || !opt.en || !opt.ru))
  const nonEmptyOptionValues = cleanedOptions.map(opt => opt.value).filter(Boolean)
  const enumDuplicates =
    catalog === 'diagnosis' && param === 'enum' && new Set(nonEmptyOptionValues).size !== nonEmptyOptionValues.length
  const caseTypesEmpty = catalog === 'event_type' && !isSchoolLesson && caseTypes.length === 0
  const hasValidationErrors = codeReserved || paramLabelMismatch || enumEmpty || enumDuplicates || caseTypesEmpty

  function toggleCaseType(type: 'pregnancy' | 'general', checked: boolean) {
    setCaseTypes(current => {
      if (checked) return current.includes(type) ? current : [...current, type]
      return current.filter(item => item !== type)
    })
  }

  function updateOption(id: string, patch: Partial<OptionDraft>) {
    setOptions(current => current.map(item => (item.id === id ? { ...item, ...patch } : item)))
  }

  function buildDefinition(fields: FormData) {
    if (catalog === 'diagnosis') {
      let paramLabel: { en: string; ru: string } | undefined
      if (param !== 'none') {
        const ru = value(fields, 'paramLabelRu').trim()
        const en = value(fields, 'paramLabelEn').trim()
        if ((ru && !en) || (!ru && en)) {
          throw new FormValidationError('Enter the parameter name in both languages or leave both empty.')
        }
        if (ru && en) paramLabel = { en, ru }
      }
      if (param === 'enum') {
        const cleaned = options
          .map(opt => ({ value: opt.value.trim(), labels: { en: opt.en.trim(), ru: opt.ru.trim() } }))
          .filter(opt => opt.value || opt.labels.en || opt.labels.ru)
        if (!cleaned.length || cleaned.some(opt => !opt.value || !opt.labels.en || !opt.labels.ru)) {
          throw new FormValidationError('Add at least one complete option for a list parameter.')
        }
        if (new Set(cleaned.map(opt => opt.value)).size !== cleaned.length) {
          throw new FormValidationError('Option codes must be unique.')
        }
        return {
          param,
          ...(paramLabel ? { paramLabel } : {}),
          options: cleaned,
          ...(availableInObgyn && suggestHighRisk ? { suggestHighRisk: true } : {}),
        }
      }
      return {
        param,
        ...(paramLabel ? { paramLabel } : {}),
        ...(availableInObgyn && suggestHighRisk ? { suggestHighRisk: true } : {}),
      }
    }
    if (catalog === 'event_type') {
      const programWeeks = nullable(fields, 'programWeeks') ?? undefined
      const selectedTypes = isSchoolLesson ? (['pregnancy'] as ('pregnancy' | 'general')[]) : caseTypes
      if (!selectedTypes.length) {
        throw new FormValidationError('Select at least one case type.')
      }
      return { ...(programWeeks ? { programWeeks } : {}), caseTypes: selectedTypes }
    }
    return null
  }

  const definitionDirty =
    (catalog === 'diagnosis' &&
      (param !== (initialDiagDef?.param ?? 'none') ||
        findingKind !== (existing?.findingKind ?? 'diagnosis') ||
        availableInObgyn !== (existing?.specialties.includes('obgyn') ?? true) ||
        suggestHighRisk !== Boolean(initialDiagDef?.suggestHighRisk) ||
        JSON.stringify(options.map(({ value: v, en, ru }) => ({ value: v, labels: { en, ru } }))) !==
          JSON.stringify(initialDiagDef?.options ?? []))) ||
    (catalog === 'event_type' &&
      !isSchoolLesson &&
      JSON.stringify([...caseTypes].sort()) !==
        JSON.stringify([...(initialEventDef?.caseTypes ?? ['pregnancy', 'general'])].sort()))

  return (
    <EditorDialog title={existing ? 'Edit dictionary entry' : 'Add dictionary entry'} onClose={onClose}>
      <EditorForm
        onCancel={onClose}
        requireChanges={Boolean(existing)}
        saveDisabled={hasValidationErrors}
        extraDirty={definitionDirty}
        save={async fields => {
          const labels = { en: value(fields, 'labelEn').trim(), ru: value(fields, 'labelRu').trim() }
          const sortOrder = integer(fields, 'sortOrder') ?? 0
          const definition = buildDefinition(fields)
          const diagnosisScope =
            catalog === 'diagnosis' ? { findingKind, specialties: availableInObgyn ? ['obgyn' as const] : [] } : {}
          if (existing) {
            const payload: ReferenceUpdateInput = {
              labels,
              sortOrder,
              definition,
              ...diagnosisScope,
              archived: existing.isSystem ? false : fields.has('archived'),
            }
            await api.editReference(existing.id, payload)
          } else {
            const code = value(fields, 'code').trim()
            const specialty = catalog === 'diagnosis' || catalog === 'event_type' ? 'obgyn' : null
            const payload = {
              catalog,
              specialty,
              code,
              labels,
              sortOrder,
              definition,
              ...diagnosisScope,
            } as ReferenceCreateInput
            await api.createReference(payload)
          }
          await client.invalidateQueries({ queryKey: referencesKey })
        }}
      >
        <TextInput
          name="code"
          label={t('Code')}
          description={
            <FieldHelp label={t('Code')}>{t('Lowercase letters, digits, hyphens or underscores.')}</FieldHelp>
          }
          value={code}
          onChange={event => setCode(event.currentTarget.value)}
          error={codeReserved ? t('The code "other" is reserved for free-text diagnoses.') : undefined}
          disabled={Boolean(existing)}
          required={!existing}
          pattern="[a-z0-9][a-z0-9_\-]*"
          maxLength={100}
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
        />
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <TextInput
            name="labelRu"
            label={t('Russian name')}
            defaultValue={existing?.labels.ru ?? ''}
            maxLength={200}
            required
          />
          <TextInput
            name="labelEn"
            label={t('English name')}
            defaultValue={existing?.labels.en ?? ''}
            maxLength={200}
            required
          />
        </SimpleGrid>
        <IntegerInput
          name="sortOrder"
          label={t('Sort order')}
          defaultValue={existing?.sortOrder ?? 100}
          min={-32768}
          max={32767}
        />
        {catalog === 'diagnosis' && (
          <>
            <NativeSelect
              label={t('Clinical entry type')}
              value={findingKind}
              data={Object.entries(findingKindLabels).map(([value, title]) => ({ value, label: t(title) }))}
              onChange={event => setFindingKind(event.currentTarget.value as typeof findingKind)}
            />
            <Checkbox
              label={t('Available in obstetrics and gynecology')}
              checked={availableInObgyn}
              onChange={event => setAvailableInObgyn(event.currentTarget.checked)}
            />
            <NativeSelect
              label={t('Parameter type')}
              value={param}
              data={Object.entries(paramLabels).map(([val, label]) => ({ value: val, label: t(label) }))}
              onChange={event => {
                const next = event.currentTarget.value as DiagnosisDefinition['param']
                setParam(next)
                if (next === 'enum' && !options.length) {
                  setOptions([{ id: crypto.randomUUID(), value: '', en: '', ru: '' }])
                }
              }}
            />
            {param !== 'none' && (
              <SimpleGrid cols={{ base: 1, sm: 2 }}>
                <TextInput
                  name="paramLabelRu"
                  label={t('Parameter name (Russian)')}
                  value={paramLabelRu}
                  onChange={event => setParamLabelRu(event.currentTarget.value)}
                  error={
                    paramLabelMismatch && !paramLabelRu.trim()
                      ? t('Enter the parameter name in both languages or leave both empty.')
                      : undefined
                  }
                  maxLength={200}
                />
                <TextInput
                  name="paramLabelEn"
                  label={t('Parameter name (English)')}
                  value={paramLabelEn}
                  onChange={event => setParamLabelEn(event.currentTarget.value)}
                  error={
                    paramLabelMismatch && !paramLabelEn.trim()
                      ? t('Enter the parameter name in both languages or leave both empty.')
                      : undefined
                  }
                  maxLength={200}
                />
              </SimpleGrid>
            )}
            {param === 'enum' && (
              <Stack gap="xs">
                <Text size="sm" fw={600}>
                  {t('Parameter options')}
                </Text>
                {options.map((opt, index) => (
                  <Paper key={opt.id} withBorder p="xs">
                    <Stack gap="xs">
                      <Group align="end" wrap="nowrap">
                        <TextInput
                          label={t('Option value')}
                          value={opt.value}
                          maxLength={100}
                          required
                          flex={1}
                          autoCorrect="off"
                          autoCapitalize="none"
                          spellCheck={false}
                          onChange={event => updateOption(opt.id, { value: event.currentTarget.value })}
                        />
                        <Button
                          type="button"
                          size="compact-sm"
                          color="red"
                          variant="subtle"
                          aria-label={t('Remove option {{number}}', { number: index + 1 })}
                          onClick={() => setOptions(current => current.filter(item => item.id !== opt.id))}
                        >
                          {t('Remove')}
                        </Button>
                      </Group>
                      <SimpleGrid cols={{ base: 1, sm: 2 }}>
                        <TextInput
                          label={t('Russian name')}
                          value={opt.ru}
                          maxLength={200}
                          required
                          onChange={event => updateOption(opt.id, { ru: event.currentTarget.value })}
                        />
                        <TextInput
                          label={t('English name')}
                          value={opt.en}
                          maxLength={200}
                          required
                          onChange={event => updateOption(opt.id, { en: event.currentTarget.value })}
                        />
                      </SimpleGrid>
                    </Stack>
                  </Paper>
                ))}
                <Button
                  type="button"
                  variant="subtle"
                  size="compact-sm"
                  onClick={() =>
                    setOptions(current => [...current, { id: crypto.randomUUID(), value: '', en: '', ru: '' }])
                  }
                >
                  {t('Add option')}
                </Button>
                {enumDuplicates && (
                  <Text size="sm" c="red" role="alert">
                    {t('Option codes must be unique.')}
                  </Text>
                )}
                {!options.length && (
                  <Text size="sm" c="red" role="alert">
                    {t('Add at least one complete option for a list parameter.')}
                  </Text>
                )}
              </Stack>
            )}
            {availableInObgyn && (
              <Checkbox
                label={t('Suggest high risk')}
                description={
                  <FieldHelp label={t('High risk')}>
                    {t('Show a high-risk suggestion when this diagnosis is added to a pregnancy.')}
                  </FieldHelp>
                }
                checked={suggestHighRisk}
                onChange={event => setSuggestHighRisk(event.currentTarget.checked)}
              />
            )}
          </>
        )}
        {catalog === 'event_type' && (
          <>
            <TextInput
              name="programWeeks"
              label={t('Program gestational weeks')}
              description={
                <FieldHelp label={t('Program weeks')}>
                  {t('Optional badge shown for antenatal classes, e.g. 15–24.')}
                </FieldHelp>
              }
              defaultValue={initialEventDef?.programWeeks ?? ''}
              maxLength={50}
            />
            <Stack gap="xs">
              <Text size="sm" fw={500}>
                {t('Applicable case types')}
              </Text>
              <Group gap="md">
                <Checkbox
                  label={t('Pregnancy')}
                  checked={isSchoolLesson ? true : caseTypes.includes('pregnancy')}
                  disabled={isSchoolLesson}
                  onChange={event => toggleCaseType('pregnancy', event.currentTarget.checked)}
                />
                <Checkbox
                  label={t('General')}
                  checked={isSchoolLesson ? false : caseTypes.includes('general')}
                  disabled={isSchoolLesson}
                  onChange={event => toggleCaseType('general', event.currentTarget.checked)}
                />
              </Group>
              {caseTypesEmpty && (
                <Text size="sm" c="red" role="alert">
                  {t('Select at least one case type.')}
                </Text>
              )}
            </Stack>
          </>
        )}
        {existing && (
          <Checkbox
            name="archived"
            label={t('Archive entry')}
            description={
              existing.isSystem
                ? t('System reference entries cannot be archived.')
                : t('Archived entries stay visible in existing records and cannot be added to new ones.')
            }
            defaultChecked={existing.archived}
            disabled={existing.isSystem}
          />
        )}
      </EditorForm>
    </EditorDialog>
  )
}

export function DictionaryDirectory({ admin, workspaceId }: { admin: boolean; workspaceId?: string }) {
  const { t, i18n } = useTranslation()
  const [catalog, setCatalog] = useState<ReferenceCatalog>('diagnosis')
  const [editing, setEditing] = useState<ReferenceEntry | 'new' | null>(null)
  const references = useReferences(admin ? undefined : workspaceId)

  const catalogOptions = (Object.entries(catalogLabels) as [ReferenceCatalog, string][]).map(([val, label]) => ({
    value: val,
    label: t(label),
  }))

  const collator = new Intl.Collator(i18n.language)
  const entries = (references.data ?? [])
    .filter(entry => entry.catalog === catalog)
    .map(item => ({ item, primary: localizedLabel(item.labels, i18n.language) }))
    .sort((left, right) => collator.compare(left.primary, right.primary))
  const existing = editing === 'new' ? null : editing

  return (
    <Stack gap="sm">
      <Group justify="space-between" align="end" wrap="wrap" gap="sm">
        <NativeSelect
          label={t('Dictionary catalog')}
          data={catalogOptions}
          value={catalog}
          className="dictionary-catalog-control"
          onChange={event => setCatalog(event.currentTarget.value as ReferenceCatalog)}
        />
        {admin && (
          <IconAction label={t('Add entry')} variant="filled" size={36} onClick={() => setEditing('new')}>
            <Plus size={18} strokeWidth={iconStroke} aria-hidden="true" />
          </IconAction>
        )}
      </Group>

      {references.isPending && <LoadingState label={t('Loading dictionaries')} variant="page" />}
      {references.error && (
        <Alert color="red" role="alert">
          <Group justify="space-between">
            <Text>{t('Unable to load dictionaries.')}</Text>
            <Button variant="subtle" onClick={() => void references.refetch()}>
              {t('Retry')}
            </Button>
          </Group>
        </Alert>
      )}
      {references.isSuccess && !entries.length && <Text c="dimmed">{t('No entries in this dictionary.')}</Text>}
      {entries.map(({ item, primary }) => {
        const secondary = i18n.language.startsWith('ru') ? item.labels.en : item.labels.ru
        const diagDef = isDiagnosisDefinition(item.definition) ? item.definition : null
        const eventDef = isEventTypeDefinition(item.definition) ? item.definition : null
        return (
          <Paper withBorder p="md" radius="md" key={item.id}>
            <Group justify="space-between" align="flex-start" className="clinic-row" wrap="nowrap">
              <Stack gap={4}>
                <Group gap="xs" wrap="wrap">
                  <Text fw={600}>{primary}</Text>
                  {item.isSystem && (
                    <Badge size="sm" variant="light" color="gray">
                      {t('System')}
                    </Badge>
                  )}
                  {item.archived && (
                    <Badge size="sm" variant="light" color="orange">
                      {t('Archived')}
                    </Badge>
                  )}
                  {diagDef?.suggestHighRisk && (
                    <Badge size="sm" variant="light" color="red">
                      {t('High risk')}
                    </Badge>
                  )}
                  {eventDef?.programWeeks && (
                    <Badge size="sm" variant="light">
                      {t('{{range}} gestational weeks', { range: eventDef.programWeeks })}
                    </Badge>
                  )}
                </Group>
                <Text c="dimmed" size="xs">
                  {secondary} · <code>{item.code}</code>
                  {diagDef && diagDef.param !== 'none'
                    ? ` · ${diagDef.paramLabel ? `${localizedLabel(diagDef.paramLabel, i18n.language)} (${t(paramLabels[diagDef.param])})` : t(paramLabels[diagDef.param])}`
                    : ''}
                </Text>
              </Stack>
              {admin && (
                <IconAction
                  label={t('Edit entry {{name}}', { name: primary })}
                  variant="subtle"
                  color="gray"
                  onClick={() => setEditing(item)}
                >
                  <Pencil size={17} strokeWidth={iconStroke} aria-hidden="true" />
                </IconAction>
              )}
            </Group>
          </Paper>
        )
      })}
      {editing && <ReferenceFormDialog catalog={catalog} existing={existing} onClose={() => setEditing(null)} />}
    </Stack>
  )
}
