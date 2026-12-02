import { Alert, Button, Group, NativeSelect, Paper, Stack, Tabs, Text, Title } from '@mantine/core'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, StickyNote, Trash2 } from 'lucide-react'
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, type PatientDetail, type ReferenceEntry, type Workspace } from '../api/client'
import { ConfirmDelete, errorLabel } from '../editor'
import { formatDate, formatTime, number } from '../i18n'
import {
  formatDiagnosis,
  isEventTypeDefinition,
  isSchoolLessonCode,
  localizedLabel,
  useReferences,
} from '../references/reference-helpers'
import { IconAction, iconStroke } from '../ui/icon-action'
import { LoadingState } from '../ui/loading-state'
import { ClinicalStatus } from './clinical-status'
import { DeliveryForm, DiagnosesForm, EventForm, ObservationForm } from './observation-forms'
import {
  deliveryMethods,
  type Event,
  eventStatuses,
  formatGestation,
  type Observation,
  observationLabel,
  type Pregnancy,
  patientName,
  statusLabels,
} from './patient-format'
import { PatientNotes } from './patient-notes'
import { PatientRecordEditor } from './patient-record-editor'
import { PregnancyTimelineBar } from './pregnancy-timeline-bar'

type WorkspaceCard = { workspaceId: string; cardId: string; writable: boolean; refresh: () => Promise<unknown> }

function Field({ label, children }: { label: string; children: ReactNode }) {
  const { t } = useTranslation()
  return (
    <div>
      <Text component="dt" size="xs" c="dimmed">
        {t(label)}
      </Text>
      <Text component="dd" size="sm" m={0}>
        {children ?? t('Unknown')}
      </Text>
    </div>
  )
}

function Section({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  const { t } = useTranslation()
  return (
    <Paper component="section" p="md" radius="md" withBorder>
      <Stack gap="sm">
        <Group justify="space-between" align="center" wrap="nowrap">
          <Title order={4}>{t(title)}</Title>
          {actions}
        </Group>
        {children}
      </Stack>
    </Paper>
  )
}

function DateField({ label, value }: { label: string; value?: string | null }) {
  return <Field label={label}>{value ? <time dateTime={value}>{formatDate(value)}</time> : null}</Field>
}

function EventDate({
  label,
  start,
  end,
  time,
}: {
  label: string
  start: string | null
  end?: string | null
  time?: string | null
}) {
  if (!start && !end) return null
  return (
    <Field label={label}>
      {start && formatDate(start)}
      {time && ` · ${formatTime(time)}`}
      {end && (start ? ` – ${formatDate(end)}` : formatDate(end))}
    </Field>
  )
}

function EditButton({ edit, label = 'Edit' }: { edit: () => void; label?: string }) {
  const { t } = useTranslation()
  return (
    <IconAction label={t(label)} variant="subtle" color="gray" size={32} onClick={edit}>
      <Pencil size={16} strokeWidth={iconStroke} aria-hidden="true" />
    </IconAction>
  )
}

function DeleteButton({ remove, label }: { remove: () => void; label: string }) {
  const { t } = useTranslation()
  return (
    <IconAction label={t(label)} color="red" variant="subtle" size={32} onClick={remove}>
      <Trash2 size={16} strokeWidth={iconStroke} aria-hidden="true" />
    </IconAction>
  )
}

function CaseEvent({
  event,
  asOf,
  eventEntry,
  hasManualTmkProgress,
  edit,
  remove,
  showTitle = true,
}: {
  event: Event
  asOf: string
  eventEntry?: ReferenceEntry
  hasManualTmkProgress: boolean
  edit?: () => void
  remove?: () => void
  showTitle?: boolean
}) {
  const { t, i18n } = useTranslation()
  const isLesson = isSchoolLessonCode(event.eventType)
  const eventDef = eventEntry && isEventTypeDefinition(eventEntry.definition) ? eventEntry.definition : null
  const programWeeks = eventDef?.programWeeks
  const target =
    event.eventType === 'kdc_referral' ? event.scheduledDate : (event.scheduledDate ?? event.targetStartDate)
  const isSystemTmkTarget = event.eventType === 'tmk' && event.source === 'system' && event.status === 'target'
  const due = isSystemTmkTarget
    ? Boolean(event.targetStartDate && event.targetStartDate < asOf && !hasManualTmkProgress)
    : Boolean(
        event.source !== 'system' &&
          target &&
          target < asOf &&
          (event.status === 'scheduled' || event.status === 'target' || !event.status),
      )
  const title = eventEntry ? localizedLabel(eventEntry.labels, i18n.language) : event.eventType

  return (
    <li className="patient-event">
      <Group justify="space-between" wrap="nowrap">
        <Group gap="xs">
          {showTitle && (
            <Text size="sm" fw={650}>
              {title}
            </Text>
          )}
          {isLesson && programWeeks && (
            <ClinicalStatus>{t('{{range}} gestational weeks', { range: programWeeks })}</ClinicalStatus>
          )}
          {!isLesson && event.status && (
            <ClinicalStatus>
              {t(event.source === 'system' ? 'Calculated target' : eventStatuses[event.status])}
            </ClinicalStatus>
          )}
          {due && <ClinicalStatus tone="warning">{t('Follow up on outcome')}</ClinicalStatus>}
        </Group>
        {edit && remove && (
          <Group gap={4} wrap="nowrap">
            <EditButton edit={edit} label="Edit event" />
            <DeleteButton remove={remove} label="Delete event" />
          </Group>
        )}
      </Group>
      {isLesson ? (
        <dl className="patient-fields">
          <Field label="Class date">
            {event.actualStartDate ? (
              <time dateTime={event.actualStartDate}>{formatDate(event.actualStartDate)}</time>
            ) : (
              '—'
            )}
          </Field>
        </dl>
      ) : (
        <dl className="patient-fields">
          <EventDate label="Reference date" start={event.referenceDate} />
          <EventDate label="Referral date" start={event.referralDate} />
          <EventDate label="Target window" start={event.targetStartDate} end={event.targetEndDate} />
          <EventDate label="Scheduled appointment" start={event.scheduledDate} time={event.scheduledTime} />
          <EventDate label="Actual date or period" start={event.actualStartDate} end={event.actualEndDate} />
          {event.specialist && <Field label="Specialist">{event.specialist}</Field>}
          {event.result && (
            <Field label="Outcome details">
              <span className="patient-note">{event.result}</span>
            </Field>
          )}
        </dl>
      )}
      {event.notes && (
        <Text size="sm" className="patient-note">
          {event.notes}
        </Text>
      )}
    </li>
  )
}

function PregnancySummary({ item }: { item: Pregnancy }) {
  const { t } = useTranslation()
  const { timeline, regWeeks, regDays, referenceGestation } = item
  return (
    <dl className="patient-fields">
      <DateField label="Registration date" value={item.regDate} />
      <Field label="Gestation at registration">
        {regWeeks !== null
          ? formatGestation({ weeks: regWeeks, days: regDays ?? undefined })
          : regDays !== null
            ? t('recordedDays', { number: number(regDays) })
            : null}
      </Field>
      <Field label={item.status === 'active' ? 'Current gestation' : 'Gestation at outcome'}>
        {timeline?.gestation && formatGestation(timeline.gestation)}
      </Field>
      {timeline?.gestationDate && <DateField label="Gestation calculated on" value={timeline.gestationDate} />}
      <Field label="Fetus count">{number(item.fetusCount)}</Field>
      {(item.fetusCount > 1 || item.chorionCount !== null) && (
        <Field label="Chorion count">{item.chorionCount === null ? null : number(item.chorionCount)}</Field>
      )}
      {item.previousCsCount !== null && <Field label="Previous cesareans">{number(item.previousCsCount)}</Field>}
      {referenceGestation && (
        <Field label="Gestation on the source record date">
          {formatGestation(referenceGestation)}
          {referenceGestation.date && ` · ${formatDate(referenceGestation.date)}`}
          {referenceGestation.sourceNote && (
            <Text component="span" display="block" size="sm" className="patient-note">
              {referenceGestation.sourceNote}
            </Text>
          )}
        </Field>
      )}
    </dl>
  )
}

function PregnancyOutcome({ item, edit }: { item: Pregnancy; edit?: () => void }) {
  const { t } = useTranslation()
  const outcome = item.deliveryOutcome
  return (
    <Section title="Outcome" actions={edit && <EditButton edit={edit} label="Edit outcome" />}>
      <dl className="patient-fields">
        <Field label="Outcome">{t(statusLabels[item.status])}</Field>
        <DateField label={item.status === 'delivered' ? 'Delivery date' : 'Outcome date'} value={item.outcomeDate} />
        {item.status === 'delivered' && (
          <Field label="Calculated gestation at delivery">
            {item.calculatedGestationAtDelivery && formatGestation(item.calculatedGestationAtDelivery)}
          </Field>
        )}
        {outcome?.gestation && (
          <Field label="Recorded gestation at outcome">{formatGestation(outcome.gestation)}</Field>
        )}
        {outcome?.facility && <Field label="Facility">{outcome.facility}</Field>}
        {outcome?.method && <Field label="Delivery method">{t(deliveryMethods[outcome.method])}</Field>}
        {outcome?.complications && (
          <Field label="Complications">
            <span className="patient-note">{outcome.complications}</span>
          </Field>
        )}
        {outcome?.comment && (
          <Field label="Comment">
            <span className="patient-note">{outcome.comment}</span>
          </Field>
        )}
      </dl>
      {outcome?.newborns?.length ? (
        <ol className="patient-newborns">
          {outcome.newborns.map((newborn, index) => (
            <li key={`newborn-${index + 1}`}>
              <Text size="sm" fw={650}>
                {t('Newborn {{number}}', { number: number(index + 1) })}
              </Text>
              <dl className="patient-fields">
                {newborn.sex && <Field label="Sex">{t(newborn.sex === 'female' ? 'Female' : 'Male')}</Field>}
                {newborn.weightGrams !== undefined && (
                  <Field label="Weight">{t('grams', { number: number(newborn.weightGrams) })}</Field>
                )}
                {newborn.lengthCm !== undefined && (
                  <Field label="Length">{t('centimeters', { number: number(newborn.lengthCm) })}</Field>
                )}
                {Boolean(newborn.apgar?.length) && (
                  <Field label="Apgar scores">{newborn.apgar?.map(number).join(', ')}</Field>
                )}
              </dl>
            </li>
          ))}
        </ol>
      ) : null}
    </Section>
  )
}

type CaseAction =
  | { type: 'edit' | 'delete' | 'delivery' | 'diagnoses' }
  | { type: 'event'; event?: Event }
  | { type: 'delete-event'; event: Event }

type GroupName = 'current' | 'history'
const observationGroup = (status: Observation['status']): GroupName =>
  status === 'active' || status === 'monitoring' ? 'current' : 'history'

function CaseDetails({
  item,
  patient,
  workspaceId,
  cardId,
  writable,
  refresh,
  choose,
}: WorkspaceCard & {
  item: Observation
  patient: PatientDetail
  choose: (group: GroupName, id: string | null) => void
}) {
  const { t, i18n } = useTranslation()
  const [action, setAction] = useState<CaseAction | null>(null)
  const references = useReferences()
  const close = () => setAction(null)
  const pregnancy = item.caseType === 'pregnancy' ? item : undefined
  const dictionaryDiagnoses = item.diagnoses.filter(diagnosis => diagnosis.code !== 'other')
  const otherDiagnoses = item.diagnoses.filter(diagnosis => diagnosis.code === 'other')

  const diagnosisByCode = new Map(
    (references.data ?? []).filter(entry => entry.catalog === 'diagnosis').map(entry => [entry.code, entry]),
  )
  const eventTypeByCode = new Map(
    (references.data ?? []).filter(entry => entry.catalog === 'event_type').map(entry => [entry.code, entry]),
  )

  const visibleEvents = item.events.filter(
    event =>
      !pregnancy || event.source !== 'system' || !['estimated_due_date', 'maternity_leave'].includes(event.eventType),
  )
  const tmkEvents = visibleEvents.filter(event => event.eventType === 'tmk')
  const hasManualTmkProgress = tmkEvents.some(
    event => event.source === 'manual' && (event.status === 'scheduled' || event.status === 'completed'),
  )
  const tmkEntry = eventTypeByCode.get('tmk')
  const tmkTitle = tmkEntry ? localizedLabel(tmkEntry.labels, i18n.language) : t('Telemedicine consultation')

  function eventRow(event: Event, showTitle = true) {
    const editable = writable && event.source !== 'system'
    return (
      <CaseEvent
        key={event.id}
        event={event}
        asOf={patient.asOf}
        eventEntry={eventTypeByCode.get(event.eventType)}
        hasManualTmkProgress={hasManualTmkProgress}
        showTitle={showTitle}
        edit={editable ? () => setAction({ type: 'event', event }) : undefined}
        remove={editable ? () => setAction({ type: 'delete-event', event }) : undefined}
      />
    )
  }

  return (
    <Stack gap="sm">
      <Section
        title={pregnancy ? 'Pregnancy' : 'Gynecological observation'}
        actions={
          writable && (
            <Group gap={4} wrap="nowrap">
              <EditButton edit={() => setAction({ type: 'edit' })} label="Edit observation" />
              <DeleteButton remove={() => setAction({ type: 'delete' })} label="Delete observation" />
            </Group>
          )
        }
      >
        <Group gap="xs">
          <ClinicalStatus tone={observationGroup(item.status) === 'current' ? 'active' : 'info'}>
            {t(statusLabels[item.status])}
          </ClinicalStatus>
          {pregnancy?.highRisk && <ClinicalStatus tone="risk">{t('High risk')}</ClinicalStatus>}
          {pregnancy && item.age !== null && item.age < 18 && (
            <ClinicalStatus tone="warning">{t('Under 18')}</ClinicalStatus>
          )}
        </Group>
        {pregnancy && <PregnancyTimelineBar pregnancy={pregnancy} asOf={patient.asOf} />}
        {pregnancy && <PregnancySummary item={pregnancy} />}
        {(item.reason || item.tags.length > 0) && (
          <dl className="patient-fields">
            {item.reason && <Field label="Reason for visit">{item.reason}</Field>}
            {item.tags.length > 0 && <Field label="Tags">{item.tags.join(', ')}</Field>}
          </dl>
        )}
      </Section>
      {pregnancy && (
        <Section title="Calculated dates">
          <dl className="patient-fields">
            <DateField label="Expected maternity leave start" value={pregnancy.timeline?.leaveStart} />
            <DateField label="Expected maternity leave end" value={pregnancy.timeline?.leaveEnd} />
            <DateField label="Estimated due date" value={pregnancy.timeline?.edd} />
          </dl>
        </Section>
      )}
      {pregnancy && pregnancy.status !== 'active' && (
        <PregnancyOutcome
          item={pregnancy}
          edit={
            writable ? () => setAction({ type: pregnancy.status === 'delivered' ? 'delivery' : 'edit' }) : undefined
          }
        />
      )}
      {(writable || item.diagnoses.length > 0) && (
        <Section
          title="Diagnoses and risk factors"
          actions={
            writable && <EditButton edit={() => setAction({ type: 'diagnoses' })} label="Diagnoses and risk factors" />
          }
        >
          {dictionaryDiagnoses.length > 0 && (
            <ul className="patient-clinical-list">
              {dictionaryDiagnoses.map((diagnosis, index) => (
                <li key={`${diagnosis.code}-${index}`}>
                  {formatDiagnosis(diagnosis, diagnosisByCode.get(diagnosis.code), i18n.language)}
                </li>
              ))}
            </ul>
          )}
          {otherDiagnoses.length > 0 && (
            <Stack gap="xs">
              <Title order={5} size="sm">
                {t('Other')}
              </Title>
              <ul className="patient-clinical-list">
                {otherDiagnoses.map((diagnosis, index) => (
                  <li key={`${index}:${diagnosis.text}`} className="patient-note">
                    {diagnosis.text}
                  </li>
                ))}
              </ul>
            </Stack>
          )}
        </Section>
      )}
      {(writable || visibleEvents.length > 0) && (
        <Section
          title="Events"
          actions={
            writable && (
              <IconAction label={t('Add event')} variant="light" size={32} onClick={() => setAction({ type: 'event' })}>
                <Plus size={16} strokeWidth={iconStroke} aria-hidden="true" />
              </IconAction>
            )
          }
        >
          {visibleEvents.length > 0 && (
            <ul className="patient-events">
              {visibleEvents.map(event => {
                if (event.eventType !== 'tmk') return eventRow(event)
                if (event.id !== tmkEvents[0]?.id) return null
                return (
                  <li key={event.id}>
                    <Stack gap="xs">
                      <Title order={5} size="sm">
                        {tmkTitle}
                      </Title>
                      <ul className="patient-events">{tmkEvents.map(tmkItem => eventRow(tmkItem, false))}</ul>
                    </Stack>
                  </li>
                )
              })}
            </ul>
          )}
        </Section>
      )}
      {action?.type === 'edit' && (
        <ObservationForm
          item={item}
          type={item.caseType}
          previousCs={null}
          close={close}
          save={async input => {
            await api.editObservation(workspaceId, cardId, item.id, input)
            await refresh()
            choose(observationGroup(input.status), item.id)
          }}
        />
      )}
      {action?.type === 'delete' && (
        <ConfirmDelete
          title="Delete observation"
          onClose={close}
          remove={async () => {
            await api.deleteObservation(workspaceId, cardId, item.id)
            await refresh()
          }}
        />
      )}
      {action?.type === 'delivery' && pregnancy && (
        <DeliveryForm
          item={pregnancy}
          close={close}
          save={async input => {
            await api.editDelivery(workspaceId, cardId, item.id, input)
            await refresh()
            choose('history', item.id)
          }}
        />
      )}
      {action?.type === 'diagnoses' && (
        <DiagnosesForm
          item={item}
          close={close}
          save={async diagnoses => {
            await api.editDiagnoses(workspaceId, cardId, item.id, diagnoses)
            await refresh()
          }}
        />
      )}
      {action?.type === 'event' && (
        <EventForm
          observation={item}
          event={action.event}
          close={close}
          save={async input => {
            if (action.event) await api.editEvent(workspaceId, cardId, item.id, action.event.id, input)
            else await api.createEvent(workspaceId, cardId, item.id, input)
            await refresh()
          }}
        />
      )}
      {action?.type === 'delete-event' && (
        <ConfirmDelete
          title="Delete event"
          onClose={close}
          remove={async () => {
            await api.deleteEvent(workspaceId, cardId, item.id, action.event.id)
            await refresh()
          }}
        />
      )}
    </Stack>
  )
}

export type RenderPatientHeader = (
  name: string | undefined,
  backLabel: string,
  back: () => void,
  rightActions?: ReactNode,
) => ReactNode

type CardProps = {
  workspace: Workspace
  cardId: string
  selectedObservation: string | null
  writable: boolean
  closeCard: () => void
  openCard: (id: string) => void
  openRelated: (workspaceId: string, cardId: string) => void
}

function previousCsCount(patient: PatientDetail) {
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

function Card({
  patient,
  selectedObservation,
  workspace,
  writable,
  closeCard,
  openCard,
  openRelated,
  refresh,
}: CardProps & {
  patient: PatientDetail
  refresh: () => Promise<unknown>
}) {
  const { t } = useTranslation()
  const [group, setGroup] = useState<GroupName>(() =>
    patient.history.some(item => item.id === selectedObservation) || (!patient.current.length && patient.history.length)
      ? 'history'
      : 'current',
  )
  const [selected, setSelected] = useState({ current: selectedObservation, history: selectedObservation })
  const [action, setAction] = useState<'edit' | 'delete' | 'add-observation' | null>(null)
  const close = () => setAction(null)
  const items = patient[group]
  const observation = items.find(item => item.id === selected[group]) ?? items[0]
  const historicalPregnancy = group === 'history' && observation?.caseType === 'pregnancy'
  const age = historicalPregnancy ? observation.age : patient.age
  const cardId = patient.id
  const workspaceId = workspace.id
  function choose(value: GroupName, id: string | null) {
    setGroup(value)
    setSelected(previous => ({ ...previous, [value]: id }))
  }

  return (
    <Stack gap="md">
      <Paper p="md" radius="md" withBorder>
        <Stack gap="sm">
          <Group justify="space-between" align="flex-start" wrap="nowrap" gap="sm">
            <dl className="patient-fields" style={{ flex: 1, minWidth: 0 }}>
              <DateField label="Date of birth" value={patient.birthDate} />
              <Field label={historicalPregnancy ? 'Age at outcome' : 'Age'}>
                {age === null ? null : t('years', { count: age, number: number(age) })}
              </Field>
              <Field label="Record number">{patient.localRecordNumber}</Field>
              {patient.surnameHistory.length > 0 && (
                <Field label="Previous surnames">{patient.surnameHistory.join(', ')}</Field>
              )}
              {patient.phone && <Field label="Contact phone">{patient.phone}</Field>}
              {patient.obgyn && (
                <Field label="Rh factor">
                  {t(patient.obgyn.rhFactor === 'positive' ? 'Rh positive' : 'Rh negative')}
                </Field>
              )}
              {patient.tags.length > 0 && <Field label="Tags">{patient.tags.join(', ')}</Field>}
              {patient.customFields.map((field, index) => (
                <div key={`${index}:${field.label}`}>
                  <Text component="dt" size="xs" c="dimmed">
                    {field.label}
                  </Text>
                  <Text component="dd" size="sm" m={0} style={{ whiteSpace: 'pre-wrap' }}>
                    {field.value}
                  </Text>
                </div>
              ))}
            </dl>
            {writable && (
              <Group gap={4} wrap="nowrap">
                <EditButton edit={() => setAction('edit')} label="Edit patient details" />
                <DeleteButton label="Delete patient card" remove={() => setAction('delete')} />
              </Group>
            )}
          </Group>
          {patient.linkedCards.length > 0 && (
            <Group gap="xs">
              {patient.linkedCards.map(card => (
                <Button
                  variant="subtle"
                  size="compact-sm"
                  key={card.cardId}
                  onClick={() => openRelated(card.workspaceId, card.cardId)}
                >
                  {card.workspaceName}
                </Button>
              ))}
            </Group>
          )}
        </Stack>
      </Paper>
      <Tabs
        value={group}
        onChange={value => {
          if (value === 'current' || value === 'history') setGroup(value)
        }}
      >
        <Tabs.List aria-label={t('Observations')} className="patient-tabs-list">
          <Tabs.Tab value="current">{t('Current observations')}</Tabs.Tab>
          <Tabs.Tab value="history">{t('History')}</Tabs.Tab>
          {writable && (
            <div className="patient-tabs-action">
              <IconAction
                label={t('Add observation')}
                variant="light"
                size={32}
                onClick={() => setAction('add-observation')}
              >
                <Plus size={16} strokeWidth={iconStroke} aria-hidden="true" />
              </IconAction>
            </div>
          )}
        </Tabs.List>
        <Tabs.Panel value={group} pt="md">
          <Stack gap="sm">
            {items.length > 1 && (
              <NativeSelect
                label={t(group === 'current' ? 'Current observation' : 'Past observation')}
                value={observation.id}
                data={items.map(item => ({ value: item.id, label: observationLabel(item) }))}
                onChange={event => choose(group, event.currentTarget.value)}
              />
            )}
            {observation ? (
              <CaseDetails
                key={observation.id}
                item={observation}
                patient={patient}
                workspaceId={workspaceId}
                cardId={cardId}
                writable={writable}
                refresh={refresh}
                choose={choose}
              />
            ) : (
              <Text c="dimmed">{t(group === 'current' ? 'No current observations.' : 'No past observations.')}</Text>
            )}
          </Stack>
        </Tabs.Panel>
      </Tabs>
      {action === 'edit' && (
        <PatientRecordEditor workspaceId={workspaceId} patient={patient} close={close} openCard={openCard} />
      )}
      {action === 'delete' && (
        <ConfirmDelete
          title="Delete patient card"
          onClose={close}
          remove={async () => {
            await api.deletePatient(workspaceId, cardId)
            closeCard()
            void refresh()
          }}
        >
          <Text>{t('The card and its records will move to Deleted cards. You can restore it there.')}</Text>
        </ConfirmDelete>
      )}
      {action === 'add-observation' && (
        <ObservationForm
          type={workspace.defaultCaseType}
          previousCs={previousCsCount(patient)}
          close={close}
          save={async input => {
            const { id } = await api.createObservation(workspaceId, cardId, input)
            await refresh()
            choose(observationGroup(input.status), id)
          }}
        />
      )}
    </Stack>
  )
}

export function PatientDetails({ renderHeader, ...props }: CardProps & { renderHeader: RenderPatientHeader }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const { workspace, cardId, selectedObservation, closeCard, writable } = props
  const [showNotes, setShowNotes] = useState(false)
  const cardScroll = useRef<number | null>(null)
  const detail = useQuery({
    queryKey: ['workspace', workspace.id, 'patient', cardId],
    queryFn: ({ signal }) => api.patient(workspace.id, cardId, signal),
  })
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['workspace', workspace.id] })

  useLayoutEffect(() => {
    if (showNotes) {
      window.scrollTo(0, 0)
    } else if (cardScroll.current !== null) {
      window.scrollTo(0, cardScroll.current)
      cardScroll.current = null
    }
  }, [showNotes])

  function openNotes() {
    cardScroll.current = window.scrollY
    setShowNotes(true)
  }

  const notesCount = detail.data?.notes.length ?? 0
  const notesButton =
    !showNotes && detail.data ? (
      <IconAction
        label={notesCount > 0 ? t('Notes ({{count}})', { count: notesCount }) : t('Notes')}
        size={40}
        variant="subtle"
        color="gray"
        indicator={notesCount > 0}
        indicatorLabel={notesCount > 99 ? '99+' : notesCount}
        onClick={openNotes}
      >
        <StickyNote size={20} strokeWidth={iconStroke} aria-hidden="true" />
      </IconAction>
    ) : null

  return (
    <Stack gap="md" className="patient-detail">
      {renderHeader(
        detail.data && patientName(detail.data),
        t(showNotes ? 'Back to patient card' : 'Back to patients'),
        showNotes ? () => setShowNotes(false) : closeCard,
        notesButton,
      )}
      {detail.isPending ? (
        <LoadingState label={t('Loading patient card')} variant="page" />
      ) : detail.isError ? (
        <Alert color="red" role="alert">
          {t(errorLabel(detail.error, 'This patient card is unavailable in this workspace.'))}
        </Alert>
      ) : (
        <>
          <div hidden={showNotes}>
            <Card key={selectedObservation} patient={detail.data} refresh={refresh} {...props} />
          </div>
          {showNotes && (
            <PatientNotes
              notes={detail.data.notes}
              workspaceId={workspace.id}
              cardId={cardId}
              writable={writable}
              refresh={refresh}
            />
          )}
        </>
      )}
    </Stack>
  )
}
