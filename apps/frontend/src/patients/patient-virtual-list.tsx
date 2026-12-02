import { Text, UnstyledButton } from '@mantine/core'
import { useVirtualizer } from '@tanstack/react-virtual'
import { type ReactNode, type RefObject, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import type { PatientList, PatientListQuery } from '../api/client'
import { formatDate, number } from '../i18n'
import { LoadingState } from '../ui/loading-state'
import { ClinicalStatus } from './clinical-status'
import { formatGestation, patientName, statusLabels } from './patient-format'

export type PatientRow = PatientList['rows'][number]
export type PatientSort = PatientListQuery['sort']

function Metric({ label, children }: { label: string; children: ReactNode }) {
  const { t } = useTranslation()
  return (
    <span className="patient-row-metric">
      <Text component="span" c="dimmed" size="xs">
        {label}
      </Text>
      <Text component="span" size="sm" fw={500}>
        {children ?? t('Unknown')}
      </Text>
    </span>
  )
}

function PatientListRow({ row, sort, open }: { row: PatientRow; sort: PatientSort; open: () => void }) {
  const { t } = useTranslation()
  const { age, localRecordNumber, observation } = row
  const pregnancy = observation?.caseType === 'pregnancy' ? observation : null
  const outcome = pregnancy && pregnancy.status !== 'active'
  const timeline = pregnancy?.timeline
  return (
    <UnstyledButton type="button" className="patient-row" onClick={open}>
      <span className="patient-row-identity">
        <span className="patient-row-heading">
          <Text component="span" fw={650}>
            {patientName(row)}
          </Text>
          {pregnancy?.highRisk && <ClinicalStatus tone="risk">{t('High risk')}</ClinicalStatus>}
        </span>
        <span className="patient-row-meta">
          <span>{age === null ? t('Age unknown') : t('years', { count: age, number: number(age) })}</span>
          {localRecordNumber && <span>{t('Record {{number}}', { number: localRecordNumber })}</span>}
          {sort === 'birth' && (
            <span>{t('Born {{date}}', { date: row.birthDate ? formatDate(row.birthDate) : t('Unknown') })}</span>
          )}
          {sort === 'registration' && (
            <span>
              {t('Registered {{date}}', { date: pregnancy?.regDate ? formatDate(pregnancy.regDate) : t('Unknown') })}
            </span>
          )}
        </span>
        {outcome && (
          <Text component="span" size="sm" fw={600}>
            {t(statusLabels[pregnancy.status])}
            {pregnancy.outcomeDate && ` · ${formatDate(pregnancy.outcomeDate)}`}
          </Text>
        )}
      </span>
      {observation?.caseType === 'pregnancy' && (
        <span className="patient-row-metrics">
          <Metric label={t(outcome ? 'Gestation at outcome' : 'Gestation')}>
            {timeline?.gestation ? formatGestation(timeline.gestation) : null}
          </Metric>
          <Metric label={t('Est. due date')}>{timeline && formatDate(timeline.edd)}</Metric>
        </span>
      )}
      {observation?.caseType === 'general' && (
        <span className="patient-row-metrics">
          <Metric label={t('Reason for visit')}>{observation.reason}</Metric>
          <Metric label={t('Status')}>{t(statusLabels[observation.status])}</Metric>
        </span>
      )}
    </UnstyledButton>
  )
}

export function PatientVirtualList({
  rows,
  sort,
  mobile,
  hidden,
  scrollRef,
  hasMore,
  loadingMore,
  loadMore,
  onOpen,
}: {
  rows: PatientRow[]
  sort: PatientSort
  mobile: boolean
  hidden: boolean
  scrollRef: RefObject<HTMLDivElement | null>
  hasMore: boolean
  loadingMore: boolean
  loadMore: () => void
  onOpen: (row: PatientRow) => void
}) {
  const { t } = useTranslation()

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => (mobile ? 124 : 84),
    overscan: 8,
    gap: 8,
    enabled: !hidden,
    getItemKey: index => rows[index]?.id ?? index,
  })

  const virtualItems = virtualizer.getVirtualItems()
  const lastIndex = virtualItems[virtualItems.length - 1]?.index ?? -1

  useEffect(() => {
    if (!hidden && hasMore && !loadingMore && rows.length > 0 && lastIndex >= rows.length - 10) {
      loadMore()
    }
  }, [hasMore, hidden, lastIndex, loadMore, loadingMore, rows.length])

  return (
    <>
      <ul
        className="patient-list-virtual"
        aria-label={t('Patient results')}
        style={{ height: `${virtualizer.getTotalSize()}px` }}
      >
        {virtualItems.map(virtualItem => {
          const row = rows[virtualItem.index]
          if (!row) return null
          return (
            <li
              key={virtualItem.key}
              data-index={virtualItem.index}
              ref={virtualizer.measureElement}
              className="patient-list-virtual-item"
              style={{ transform: `translateY(${virtualItem.start}px)` }}
            >
              <PatientListRow row={row} sort={sort} open={() => onOpen(row)} />
            </li>
          )
        })}
      </ul>
      {loadingMore && <LoadingState label={t('Loading more patients')} variant="inline" />}
    </>
  )
}
