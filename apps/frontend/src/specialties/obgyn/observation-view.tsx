import { Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { api } from '../../api/client'
import { formatDate, number } from '../../i18n'
import { DateField, EditButton, Field, Section } from '../../patients/card-sections'
import { ClinicalStatus, OutcomeWarning } from '../../patients/clinical-status'
import {
  deliveryMethods,
  formatGestation,
  type Observation,
  observationLabel,
  type Pregnancy,
  statusLabels,
} from '../../patients/patient-format'
import { PregnancyTimelineBar } from '../../patients/pregnancy-timeline-bar'
import { DeliveryForm } from './observation-forms'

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
      {item.twinType && (
        <Field label="Twin pregnancy type">
          {t(
            {
              dcda: 'Dichorionic diamniotic (DCDA)',
              mcda: 'Monochorionic diamniotic (MCDA)',
              mcma: 'Monochorionic monoamniotic (MCMA)',
            }[item.twinType],
          )}
        </Field>
      )}
      {item.conjoinedTwins && <Field label="Conjoined twins">{t('Yes')}</Field>}
      {item.previousCsCount !== null && <Field label="Previous cesareans">{number(item.previousCsCount)}</Field>}
      {referenceGestation && (
        <>
          <Field label="Gestation on the source record date">
            {formatGestation(referenceGestation)}
            {referenceGestation.date && ` · ${formatDate(referenceGestation.date)}`}
          </Field>
          {referenceGestation.sourceNote && (
            <Field label="Source comment" wide>
              <span className="patient-note">{referenceGestation.sourceNote}</span>
            </Field>
          )}
        </>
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

function Badges({ item }: { item: Observation }) {
  const { t } = useTranslation()
  if (item.caseType !== 'pregnancy') return null
  return (
    <>
      {item.highRisk && <ClinicalStatus tone="risk">{t('High risk')}</ClinicalStatus>}
      {item.age !== null && item.age < 18 && <ClinicalStatus tone="warning">{t('Under 18')}</ClinicalStatus>}
    </>
  )
}

function Summary({ item, asOf }: { item: Observation; asOf: string }) {
  if (item.caseType !== 'pregnancy') return null
  return (
    <>
      <PregnancyTimelineBar pregnancy={item} asOf={asOf} />
      <PregnancySummary item={item} />
    </>
  )
}

function AdditionalSections({
  item,
  editObservation,
  editOutcome,
}: {
  item: Observation
  editObservation?: () => void
  editOutcome?: () => void
}) {
  if (item.caseType !== 'pregnancy') return null
  const overdue = item.events.filter(event => event.source === 'system' && event.needsOutcome)
  return (
    <>
      <Section title="Calculated dates">
        <dl className="patient-fields">
          <DateField label="Expected maternity leave start" value={item.timeline?.leaveStart} />
          <DateField
            label="Expected maternity leave end"
            value={item.timeline?.leaveEnd}
            warning={overdue.some(event => event.eventType === 'maternity_leave') && <OutcomeWarning />}
          />
          <DateField
            label="Estimated due date"
            value={item.timeline?.edd}
            warning={overdue.some(event => event.eventType === 'estimated_due_date') && <OutcomeWarning />}
          />
        </dl>
      </Section>
      {item.status !== 'active' && (
        <PregnancyOutcome item={item} edit={item.status === 'delivered' ? editOutcome : editObservation} />
      )}
    </>
  )
}

function OutcomeEditor({
  item,
  workspaceId,
  cardId,
  close,
  onSaved,
}: {
  item: Observation
  workspaceId: string
  cardId: string
  close: () => void
  onSaved: () => Promise<void>
}) {
  if (item.caseType !== 'pregnancy') return null
  return (
    <DeliveryForm
      item={item}
      workspaceId={workspaceId}
      close={close}
      save={async input => {
        await api.editDelivery(workspaceId, cardId, item.id, input)
        await onSaved()
      }}
    />
  )
}

export const obgynObservationView = {
  title: (item: Observation) => (item.caseType === 'pregnancy' ? 'Pregnancy' : 'Gynecological observation'),
  label: observationLabel,
  group: (status: Observation['status']) => (status === 'active' || status === 'monitoring' ? 'current' : 'history'),
  useOutcomeAge: (item?: Observation) => item?.caseType === 'pregnancy' && item.status !== 'active',
  Badges,
  Summary,
  AdditionalSections,
  OutcomeEditor,
} as const
