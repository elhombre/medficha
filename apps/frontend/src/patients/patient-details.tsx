import { Alert, Button, Group, NativeSelect, Paper, Stack, Tabs, Text, Title } from '@mantine/core'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, StickyNote, Trash2 } from 'lucide-react'
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, type PatientDetail, type ReferenceEntry, type Workspace } from '../api/client'
import { ConfirmDelete, errorLabel } from '../editor'
import { formatDate, formatTime, number } from '../i18n'
import { formatDiagnosis, localizedLabel, useReferences } from '../references/reference-helpers'
import { specialtyViews } from '../specialties/profiles'
import { IconAction, iconStroke } from '../ui/icon-action'
import { LoadingState } from '../ui/loading-state'
import { DateField, EditButton, Field, Section } from './card-sections'
import { rhFactorLabel } from './clinical-profile-fields'
import { ClinicalStatus, OutcomeWarning } from './clinical-status'
import { DiagnosesForm, EventForm } from './observation-forms'
import { type Event, eventStatuses, type Observation, patientName, statusLabels } from './patient-format'
import { PatientNotes } from './patient-notes'
import { PatientRecordEditor } from './patient-record-editor'

type WorkspaceCard = { workspaceId: string; cardId: string; writable: boolean; refresh: () => Promise<unknown> }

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
  rules,
  eventEntry,
  edit,
  remove,
  heading,
}: {
  event: Event
  rules: (typeof specialtyViews)[Workspace['specialty']]['events']
  eventEntry?: ReferenceEntry
  edit?: () => void
  remove?: () => void
  heading?: string
}) {
  const { t, i18n } = useTranslation()
  const attendance = rules.attendanceOnly(event.eventType)
  const programWeeks = rules.programLabel(eventEntry)
  const title = heading ?? (eventEntry ? localizedLabel(eventEntry.labels, i18n.language) : event.eventType)

  return (
    <li className="patient-event">
      <Group justify="space-between" wrap="nowrap">
        <Group gap="xs">
          <Text size="sm" fw={650}>
            {title}
          </Text>
          {attendance && programWeeks && (
            <ClinicalStatus>{t('{{range}} gestational weeks', { range: programWeeks })}</ClinicalStatus>
          )}
          {!attendance && event.status && (
            <ClinicalStatus tone={event.status === 'no_show' ? 'warning' : 'info'}>
              {t(event.source === 'system' ? 'Calculated target' : eventStatuses[event.status])}
            </ClinicalStatus>
          )}
          {event.needsOutcome && <OutcomeWarning />}
        </Group>
        {edit && remove && (
          <Group gap={4} wrap="nowrap">
            <EditButton edit={edit} label="Edit event" />
            <DeleteButton remove={remove} label="Delete event" />
          </Group>
        )}
      </Group>
      <dl className="patient-fields">
        {attendance ? (
          <Field label={rules.attendanceDateLabel}>
            {event.actualStartDate ? (
              <time dateTime={event.actualStartDate}>{formatDate(event.actualStartDate)}</time>
            ) : (
              '—'
            )}
          </Field>
        ) : (
          <>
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
          </>
        )}
        {event.notes && (
          <Field label="Comment" wide>
            <span className="patient-note">{event.notes}</span>
          </Field>
        )}
      </dl>
    </li>
  )
}

type CaseAction =
  | { type: 'edit' | 'delete' | 'outcome' | 'diagnoses' }
  | { type: 'event'; event?: Event }
  | { type: 'delete-event'; event: Event }

type GroupName = 'current' | 'history'
function CaseDetails({
  workspace,
  item,
  patient,
  workspaceId,
  cardId,
  writable,
  refresh,
  choose,
}: WorkspaceCard & {
  workspace: Workspace
  item: Observation
  patient: PatientDetail
  choose: (group: GroupName, id: string | null) => void
}) {
  const { t, i18n } = useTranslation()
  const [action, setAction] = useState<CaseAction | null>(null)
  const references = useReferences(workspaceId)
  const close = () => setAction(null)
  const { observation, events, ObservationEditor } = specialtyViews[workspace.specialty]
  const dictionaryDiagnoses = item.diagnoses.filter(diagnosis => diagnosis.code !== 'other')
  const otherDiagnoses = item.diagnoses.filter(diagnosis => diagnosis.code === 'other')

  const diagnosisByCode = new Map(
    (references.data ?? []).filter(entry => entry.catalog === 'diagnosis').map(entry => [entry.code, entry]),
  )
  const eventTypeByCode = new Map(
    (references.data ?? []).filter(entry => entry.catalog === 'event_type').map(entry => [entry.code, entry]),
  )

  const visibleEvents = events.visible(item)
  const eventGroups = new Map<string, Event[]>()
  for (const event of visibleEvents) {
    const key = events.groupBy(event)
    if (key) eventGroups.set(key, [...(eventGroups.get(key) ?? []), event])
  }

  function eventRow(event: Event, heading?: string) {
    const editable = writable && event.source !== 'system'
    return (
      <CaseEvent
        key={event.id}
        event={event}
        rules={events}
        eventEntry={eventTypeByCode.get(event.eventType)}
        heading={heading}
        edit={editable ? () => setAction({ type: 'event', event }) : undefined}
        remove={editable ? () => setAction({ type: 'delete-event', event }) : undefined}
      />
    )
  }

  return (
    <Stack gap="sm">
      <Section
        title={observation.title(item)}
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
          <ClinicalStatus tone={observation.group(item.status) === 'current' ? 'active' : 'info'}>
            {t(statusLabels[item.status])}
          </ClinicalStatus>
          <observation.Badges item={item} />
        </Group>
        <observation.Summary item={item} asOf={patient.asOf} />
        {(item.reason || item.tags.length > 0) && (
          <dl className="patient-fields">
            {item.reason && <Field label="Reason for visit">{item.reason}</Field>}
            {item.tags.length > 0 && <Field label="Tags">{item.tags.join(', ')}</Field>}
          </dl>
        )}
      </Section>
      <observation.AdditionalSections
        item={item}
        editObservation={writable ? () => setAction({ type: 'edit' }) : undefined}
        editOutcome={writable ? () => setAction({ type: 'outcome' }) : undefined}
      />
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
                  {diagnosis.fetusNumber !== undefined &&
                    ` · ${t('Fetus {{number}}', { number: number(diagnosis.fetusNumber) })}`}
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
                const key = events.groupBy(event)
                const group = key ? eventGroups.get(key) : undefined
                if (!group || !key) return eventRow(event)
                if (event.id !== group[0].id) return null
                const entry = eventTypeByCode.get(key)
                const heading = entry ? localizedLabel(entry.labels, i18n.language) : t(events.groupFallback)
                if (group.length === 1) return eventRow(event, heading)
                return (
                  <li key={event.id}>
                    <Stack gap="xs">
                      <Title order={5} size="sm">
                        {heading}
                      </Title>
                      <ul className="patient-events">
                        {group.map(grouped => eventRow(grouped, t(events.groupMemberLabel(grouped))))}
                      </ul>
                    </Stack>
                  </li>
                )
              })}
            </ul>
          )}
        </Section>
      )}
      {action?.type === 'edit' && (
        <ObservationEditor
          item={item}
          defaultType={workspace.defaultCaseType}
          patient={patient}
          close={close}
          save={async input => {
            await api.editObservation(workspaceId, cardId, item.id, input)
            await refresh()
            choose(input.caseType === workspace.defaultCaseType ? observation.group(input.status) : 'history', item.id)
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
      {action?.type === 'outcome' && (
        <observation.OutcomeEditor
          item={item}
          workspaceId={workspaceId}
          cardId={cardId}
          close={close}
          onSaved={async () => {
            await refresh()
            choose('history', item.id)
          }}
        />
      )}
      {action?.type === 'diagnoses' && (
        <DiagnosesForm
          workspace={workspace}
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
          workspace={workspace}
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
  const { observation: observationView, ObservationEditor } = specialtyViews[workspace.specialty]
  const ageAtOutcome = group === 'history' && observationView.useOutcomeAge(observation)
  const age = ageAtOutcome ? (observation?.age ?? null) : patient.age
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
              <Field label={ageAtOutcome ? 'Age at outcome' : 'Age'}>
                {age === null ? null : t('years', { count: age, number: number(age) })}
              </Field>
              <Field label="Record number">{patient.localRecordNumber}</Field>
              {patient.surnameHistory.length > 0 && (
                <Field label="Previous surnames">{patient.surnameHistory.join(', ')}</Field>
              )}
              {patient.phone && <Field label="Contact phone">{patient.phone}</Field>}
              {patient.clinical.rhFactor && (
                <Field label="Rh factor">{t(rhFactorLabel(patient.clinical.rhFactor))}</Field>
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
                data={items.map(item => ({ value: item.id, label: observationView.label(item) }))}
                onChange={event => choose(group, event.currentTarget.value)}
              />
            )}
            {observation ? (
              <CaseDetails
                workspace={workspace}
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
        <ObservationEditor
          defaultType={workspace.defaultCaseType}
          patient={patient}
          close={close}
          save={async input => {
            const { id } = await api.createObservation(workspaceId, cardId, input)
            await refresh()
            choose(observationView.group(input.status), id)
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
