import { Text, Tooltip, VisuallyHidden } from '@mantine/core'
import { CircleAlert, UserRound, UsersRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { PatientListQuery, Workspace } from '../../api/client'
import { formatDate, number } from '../../i18n'
import { formatGestation, statusLabels } from '../../patients/patient-format'
import { Metric, type PatientRowSlotProps, type PatientRowSlots } from '../../patients/patient-virtual-list'
import { gynecologyJournalFilters, obgynJournalFilters } from './journal-filters'
import './journal.css'

type Cohort = PatientListQuery['cohort']
type Direction = PatientListQuery['direction']
type Sort = PatientListQuery['sort']

const all = { value: 'all', label: 'All' } as const
const leaveStartOption = { name: 'showLeaveStart', label: 'Show leave start in list', defaultValue: true }
const presets: Record<Workspace['defaultCaseType'], { value: Cohort; label: string }[]> = {
  pregnancy: [
    { value: 'active', label: 'Active pregnancies' },
    { value: 'high-risk', label: 'High risk' },
    { value: 'outcomes', label: 'Delivered / discharged' },
    all,
  ],
  general: [{ value: 'monitoring', label: 'Under monitoring' }, all],
}

const pregnancySorts: {
  value: Sort
  label: string
  initialDirection: Direction
  directions: Record<Direction, string>
  cohorts?: Cohort[]
}[] = [
  { value: 'name', label: 'Last name', initialDirection: 'asc', directions: { asc: 'A to Z', desc: 'Z to A' } },
  {
    value: 'registration',
    label: 'Registration date',
    initialDirection: 'desc',
    directions: { asc: 'Oldest first', desc: 'Newest first' },
  },
  {
    value: 'birth',
    label: 'Date of birth',
    initialDirection: 'desc',
    directions: { asc: 'Oldest first', desc: 'Youngest first' },
  },
  {
    value: 'gestation',
    label: 'Current gestation',
    initialDirection: 'desc',
    directions: { asc: 'Shortest first', desc: 'Longest first' },
  },
  {
    value: 'leave-start',
    label: 'Leave start date',
    initialDirection: 'asc',
    directions: { asc: 'Earliest first', desc: 'Latest first' },
  },
]

function MultiplePregnancy({ fetusCount, chorionCount }: { fetusCount: number; chorionCount: number | null }) {
  const { t } = useTranslation()
  const fetuses = fetusCount === 2 ? t('Twins') : t('fetuses', { count: fetusCount, number: number(fetusCount) })
  const chorions =
    chorionCount === null
      ? t('Chorion count unknown')
      : t('chorions', { count: chorionCount, number: number(chorionCount) })
  const label = `${fetuses}, ${chorions}`
  return (
    <Tooltip label={label}>
      <span className="pregnancy-row-multiple" data-chorions={chorionCount ?? 'unknown'}>
        {fetusCount === 2 ? (
          <>
            <UserRound size={18} aria-hidden="true" />
            <UserRound size={18} className="pregnancy-row-second-twin" aria-hidden="true" />
          </>
        ) : (
          <>
            <UsersRound size={18} aria-hidden="true" />
            <span aria-hidden="true">×{number(fetusCount)}</span>
          </>
        )}
        <VisuallyHidden>{label}</VisuallyHidden>
      </span>
    </Tooltip>
  )
}

function Indicators({ row }: PatientRowSlotProps) {
  const { t } = useTranslation()
  if (row.observation?.caseType !== 'pregnancy') return null
  const { highRisk, fetusCount, chorionCount } = row.observation
  if (!highRisk && fetusCount < 2) return null
  return (
    <span className="patient-row-indicators">
      {fetusCount >= 2 && <MultiplePregnancy fetusCount={fetusCount} chorionCount={chorionCount} />}
      {highRisk && (
        <Tooltip label={t('High risk')}>
          <span className="pregnancy-row-risk">
            <CircleAlert size={22} strokeWidth={2.5} aria-hidden="true" />
            <VisuallyHidden>{t('High risk')}</VisuallyHidden>
          </span>
        </Tooltip>
      )}
    </span>
  )
}

function Details({ row, sort }: PatientRowSlotProps) {
  const { t } = useTranslation()
  const regDate = row.observation?.caseType === 'pregnancy' ? row.observation.regDate : null
  return sort === 'registration' ? (
    <span>{t('Registered {{date}}', { date: regDate ? formatDate(regDate) : t('Unknown') })}</span>
  ) : null
}

function Status({ row }: PatientRowSlotProps) {
  const { t } = useTranslation()
  const item = row.observation
  if (item?.caseType !== 'pregnancy' || item.status === 'active') return null
  return (
    <Text component="span" size="sm" fw={600}>
      {t(statusLabels[item.status])}
      {item.outcomeDate && ` · ${formatDate(item.outcomeDate)}`}
    </Text>
  )
}

function Metrics({ row, displayOptions }: PatientRowSlotProps) {
  const { t } = useTranslation()
  const item = row.observation
  if (!item)
    return (
      <Text component="span" size="sm" c="dimmed">
        {t('No observations')}
      </Text>
    )
  if (item.caseType === 'general') {
    return (
      <span className="patient-row-metrics">
        <Metric label={t('Reason for visit')}>
          <span title={item.reason ?? undefined}>{item.reason ?? t('Unknown')}</span>
        </Metric>
        <Metric label={t('Status')}>{t(statusLabels[item.status])}</Metric>
      </span>
    )
  }
  const { timeline } = item
  const showLeaveStart = displayOptions[leaveStartOption.name] ?? leaveStartOption.defaultValue
  const leaveStart = showLeaveStart ? timeline?.leaveStart : null
  return (
    <span className="patient-row-metrics pregnancy-row-metrics" data-show-leave-start={showLeaveStart || undefined}>
      <Metric label={t(item.status === 'active' ? 'Gestation' : 'Gestation at outcome')}>
        {timeline?.gestation ? formatGestation(timeline.gestation) : null}
      </Metric>
      <Metric label={t('Est. due date')}>{timeline && formatDate(timeline.edd)}</Metric>
      {leaveStart && <Metric label={t('Leave start')}>{formatDate(leaveStart)}</Metric>}
    </span>
  )
}

function GeneralMetrics(props: PatientRowSlotProps) {
  return <Metrics {...props} displayOptions={{ [leaveStartOption.name]: props.row.observation?.status === 'active' }} />
}

const rows: Record<Workspace['defaultCaseType'], PatientRowSlots> = {
  pregnancy: { Details, Status, Metrics, Indicators },
  general: { Details, Status, Metrics: GeneralMetrics },
}
const sorts = { pregnancy: pregnancySorts, general: pregnancySorts.filter(option => option.value !== 'leave-start') }
const filters = { pregnancy: obgynJournalFilters, general: gynecologyJournalFilters }
const displayControls = { pregnancy: [leaveStartOption], general: [] }
export const obgynJournal = { presets, sorts, rows, filters, displayControls }
