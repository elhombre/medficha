import { Text, UnstyledButton } from '@mantine/core'
import { useVirtualizer } from '@tanstack/react-virtual'
import { type ComponentType, type ReactNode, type RefObject, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import type { PatientList, PatientListQuery } from '../api/client'
import { formatDate, number } from '../i18n'
import { LoadingState } from '../ui/loading-state'
import { patientName } from './patient-format'
import type { PatientListDisplayOptions } from './patient-list-options'

export type PatientRow = PatientList['rows'][number]
export type PatientSort = PatientListQuery['sort']

export type PatientRowSlotProps = { row: PatientRow; sort: PatientSort; displayOptions: PatientListDisplayOptions }
export type PatientRowSlots = Record<'Details' | 'Status' | 'Metrics', ComponentType<PatientRowSlotProps>> & {
  Indicators?: ComponentType<PatientRowSlotProps>
}

export function Metric({ label, children }: { label: string; children: ReactNode }) {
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

function PatientListRow({
  open,
  view: { Details, Status, Metrics, Indicators },
  ...slotProps
}: PatientRowSlotProps & {
  open: () => void
  view: PatientRowSlots
}) {
  const { t } = useTranslation()
  const { row, sort } = slotProps
  const { age, localRecordNumber } = row
  return (
    <UnstyledButton type="button" className="patient-row" onClick={open}>
      <span className="patient-row-identity">
        <Text component="span" fw={650} className="patient-row-name" title={patientName(row)}>
          {patientName(row)}
        </Text>
        <span className="patient-row-meta">
          <span>{age === null ? t('Age unknown') : t('years', { count: age, number: number(age) })}</span>
          {localRecordNumber && <span>{t('Record {{number}}', { number: localRecordNumber })}</span>}
          {sort === 'birth' && (
            <span>{t('Born {{date}}', { date: row.birthDate ? formatDate(row.birthDate) : t('Unknown') })}</span>
          )}
          <Details {...slotProps} />
        </span>
        <Status {...slotProps} />
      </span>
      <Metrics {...slotProps} />
      {Indicators && <Indicators {...slotProps} />}
    </UnstyledButton>
  )
}

export function PatientVirtualList({
  rows,
  sort,
  view,
  displayOptions,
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
  view: PatientRowSlots
  displayOptions: PatientListDisplayOptions
  mobile: boolean
  hidden: boolean
  scrollRef: RefObject<HTMLElement | null>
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
    useCachedMeasurements: hidden,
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
              <PatientListRow
                row={row}
                sort={sort}
                view={view}
                displayOptions={displayOptions}
                open={() => onOpen(row)}
              />
            </li>
          )
        })}
      </ul>
      {loadingMore && <LoadingState label={t('Loading more patients')} variant="inline" />}
    </>
  )
}
