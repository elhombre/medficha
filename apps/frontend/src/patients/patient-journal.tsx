import { Alert, Group, NativeSelect, Paper, SegmentedControl, Stack, Text, TextInput, Title } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { Archive, FunnelX, SlidersHorizontal, UserPlus } from 'lucide-react'
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import { ApiError, api, type PatientListQuery, type Workspace } from '../api/client'
import { number } from '../i18n'
import { IconAction, iconStroke } from '../ui/icon-action'
import { LoadingState } from '../ui/loading-state'
import { useAutoHideFilters } from '../ui/preferences'
import { DeletedPatientCards } from './deleted-patients'
import { PatientDetails, type RenderPatientHeader } from './patient-details'
import { type PatientRow, PatientVirtualList } from './patient-virtual-list'
import { PersonPicker } from './person-picker'

type Cohort = PatientListQuery['cohort']
type Sort = PatientListQuery['sort']
type JournalState = {
  cohort: Cohort
  search: string
  sort: Sort
  direction: PatientListQuery['direction']
  scroll: number
}
export const JournalStateContext = createContext(new Map<string, JournalState>())

const all = { value: 'all', label: 'All' }
const cohorts: Record<Workspace['defaultCaseType'], { value: string; label: string }[]> = {
  pregnancy: [
    { value: 'active', label: 'Active pregnancies' },
    { value: 'high-risk', label: 'High risk' },
    { value: 'outcomes', label: 'Delivered / discharged' },
    all,
  ],
  general: [{ value: 'monitoring', label: 'Under monitoring' }, all],
}

const sortOptions: { value: Sort; label: string }[] = [
  { value: 'name', label: 'Last name' },
  { value: 'registration', label: 'Registration date' },
  { value: 'birth', label: 'Date of birth' },
  { value: 'gestation', label: 'Current gestation' },
]

const directionLabels: Record<Sort, Record<PatientListQuery['direction'], string>> = {
  name: { asc: 'A to Z', desc: 'Z to A' },
  registration: { asc: 'Oldest first', desc: 'Newest first' },
  birth: { asc: 'Oldest first', desc: 'Youngest first' },
  gestation: { asc: 'Shortest first', desc: 'Longest first' },
}

const pageSize = 50
const filterTransitionLockMs = 280

export function PatientJournal({
  workspace,
  cardId,
  mobile,
  writable,
  renderHeader,
  renderListHeaderAction,
  openRelated,
}: {
  workspace: Workspace
  cardId?: string
  mobile: boolean
  writable: boolean
  renderHeader: RenderPatientHeader
  renderListHeaderAction: (content: ReactNode) => ReactNode
  openRelated: (workspaceId: string, cardId: string) => void
}) {
  const { t } = useTranslation()
  const [autoHideFilters] = useAutoHideFilters()
  const [creating, setCreating] = useState(false)
  const [showDeleted, setShowDeleted] = useState(false)
  const [filtersVisible, setFiltersVisible] = useState(true)
  const filtersVisibleRef = useRef(filtersVisible)
  filtersVisibleRef.current = filtersVisible

  const filterCollapseRef = useRef<HTMLDivElement>(null)
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const lastScrollTopRef = useRef(0)
  const scrollDeltaRef = useRef(0)
  const transitionLockUntilRef = useRef(0)
  const manualHiddenAtTopRef = useRef(false)
  const hasScrolledAwayRef = useRef(false)

  const queryClient = useQueryClient()
  const { id, defaultCaseType } = workspace
  const memory = useContext(JournalStateContext)
  const remembered = memory.get(id)
  const defaultCohort = defaultCaseType === 'pregnancy' ? 'active' : 'monitoring'
  const [selectedCohort, setCohort] = useState<Cohort>(remembered?.cohort ?? defaultCohort)
  const cohort = cohorts[defaultCaseType].some(option => option.value === selectedCohort)
    ? selectedCohort
    : defaultCohort
  const [search, setSearch] = useState(remembered?.search ?? '')
  const [debouncedSearch] = useDebouncedValue(search, 200)
  const [sort, setSort] = useState<Sort>(remembered?.sort ?? 'name')
  const [direction, setDirection] = useState<PatientListQuery['direction']>(remembered?.direction ?? 'asc')
  const navigate = useNavigate()
  const location = useLocation()
  const scrollPosition = useRef<number | null>(remembered?.scroll ?? null)
  const listPath = `/workspaces/${id}/patients`
  const selectedObservation = new URLSearchParams(location.search).get('observation')
  const query = useMemo(
    () => ({ cohort, search: search ? debouncedSearch.trim() : '', sort, direction }),
    [cohort, debouncedSearch, direction, search, sort],
  )
  const list = useInfiniteQuery({
    queryKey: ['workspace', id, 'patients', query],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => api.patients(id, { ...query, limit: pageSize, cursor: pageParam }, signal),
    getNextPageParam: lastPage => lastPage.nextCursor ?? undefined,
  })

  const rows = useMemo(() => list.data?.pages.flatMap(page => page.rows) ?? [], [list.data])
  const firstPage = list.data?.pages[0]
  const totalCards = firstPage?.totalCards ?? 0
  const matchedCards = firstPage?.matchedCards ?? 0
  const hasCustomFilter = Boolean(search.trim()) || cohort !== defaultCohort || sort !== 'name' || direction !== 'asc'

  const loadMore = useCallback(() => {
    if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage()
  }, [list])

  useLayoutEffect(() => {
    if (cardId) {
      scrollPosition.current ??= scrollContainerRef.current?.scrollTop ?? 0
      window.scrollTo(0, 0)
    }
  }, [cardId])

  useLayoutEffect(() => {
    if (!cardId && list.isSuccess && scrollPosition.current !== null) {
      const target = scrollPosition.current
      scrollPosition.current = null
      const apply = () => {
        const container = scrollContainerRef.current
        if (!container) return
        transitionLockUntilRef.current = Date.now() + filterTransitionLockMs
        container.scrollTop = target
        lastScrollTopRef.current = target
        hasScrolledAwayRef.current = target > 24
      }
      apply()
      const frame = requestAnimationFrame(apply)
      return () => cancelAnimationFrame(frame)
    }
  }, [cardId, list.isSuccess])

  useEffect(() => {
    const scroll =
      !cardId && list.isSuccess ? (scrollContainerRef.current?.scrollTop ?? 0) : (memory.get(id)?.scroll ?? 0)
    memory.set(id, { cohort, search, sort, direction, scroll })
  }, [cardId, cohort, direction, id, list.isSuccess, memory, search, sort])

  useEffect(() => {
    if (cardId) return
    const container = scrollContainerRef.current
    if (!container) return

    lastScrollTopRef.current = container.scrollTop
    scrollDeltaRef.current = 0

    const onScroll = () => {
      const currentTop = Math.max(0, container.scrollTop)
      const delta = currentTop - lastScrollTopRef.current
      lastScrollTopRef.current = currentTop

      if (list.isSuccess) {
        memory.set(id, { cohort, search, sort, direction, scroll: currentTop })
      }

      if (!autoHideFilters) return
      if (Date.now() < transitionLockUntilRef.current) return

      if (currentTop > 24) {
        hasScrolledAwayRef.current = true
        manualHiddenAtTopRef.current = false
      }

      if (currentTop <= 2) {
        scrollDeltaRef.current = 0
        if (!filtersVisibleRef.current && hasScrolledAwayRef.current && !manualHiddenAtTopRef.current) {
          hasScrolledAwayRef.current = false
          transitionLockUntilRef.current = Date.now() + filterTransitionLockMs
          setFiltersVisible(true)
        }
        return
      }

      const activeElement = document.activeElement
      const focusedFilter =
        activeElement instanceof HTMLElement && filterCollapseRef.current?.contains(activeElement)
          ? activeElement
          : null
      if (focusedFilter?.matches(':focus-visible')) return

      if (delta > 0) {
        scrollDeltaRef.current = scrollDeltaRef.current > 0 ? scrollDeltaRef.current + delta : delta
      } else if (delta < 0) {
        scrollDeltaRef.current = 0
      }

      if (filtersVisibleRef.current && scrollDeltaRef.current > 24 && currentTop > 24) {
        const filterHeight = filterCollapseRef.current?.offsetHeight ?? 0
        const overflow = container.scrollHeight - container.clientHeight
        if (overflow > filterHeight + 32) {
          scrollDeltaRef.current = 0
          hasScrolledAwayRef.current = true
          transitionLockUntilRef.current = Date.now() + filterTransitionLockMs
          focusedFilter?.blur()
          setFiltersVisible(false)
        }
      }
    }

    container.addEventListener('scroll', onScroll, { passive: true })
    return () => container.removeEventListener('scroll', onScroll)
  }, [autoHideFilters, cardId, cohort, direction, id, list.isSuccess, memory, search, sort])

  function toggleFilters() {
    transitionLockUntilRef.current = Date.now() + filterTransitionLockMs
    scrollDeltaRef.current = 0
    setFiltersVisible(current => {
      const next = !current
      const top = scrollContainerRef.current?.scrollTop ?? 0
      manualHiddenAtTopRef.current = !next && top <= 2
      if (next) hasScrolledAwayRef.current = top > 24
      return next
    })
  }

  function resetScrollToTop() {
    scrollPosition.current = null
    transitionLockUntilRef.current = Date.now() + filterTransitionLockMs
    scrollDeltaRef.current = 0
    lastScrollTopRef.current = 0
    hasScrolledAwayRef.current = false
    if (scrollContainerRef.current) scrollContainerRef.current.scrollTop = 0
  }

  function openCard(targetCardId: string, observation?: string) {
    if (!cardId) scrollPosition.current = scrollContainerRef.current?.scrollTop ?? 0
    navigate(`${listPath}/${targetCardId}${observation ? `?observation=${observation}` : ''}`, {
      replace: Boolean(cardId),
    })
  }

  function openPatient(row: PatientRow) {
    openCard(row.id, row.observation?.id)
  }

  function closePatient() {
    navigate(listPath, { replace: true })
  }

  function resetFilters() {
    resetScrollToTop()
    setSearch('')
    setCohort('all')
  }

  const translate = (option: { value: string; label: string }) => ({ ...option, label: t(option.label) })
  const presets = cohorts[defaultCaseType].map(translate)
  const detail = cardId && (
    <PatientDetails
      key={cardId}
      workspace={workspace}
      cardId={cardId}
      selectedObservation={selectedObservation}
      writable={writable}
      renderHeader={renderHeader}
      closeCard={closePatient}
      openCard={openCard}
      openRelated={openRelated}
    />
  )

  return (
    <>
      {!cardId &&
        renderListHeaderAction(
          <IconAction
            label={t(filtersVisible ? 'Hide filters' : 'Show filters')}
            size={40}
            variant={filtersVisible ? 'light' : 'subtle'}
            color={filtersVisible ? undefined : 'gray'}
            expanded={filtersVisible}
            indicator={hasCustomFilter}
            onClick={toggleFilters}
          >
            <SlidersHorizontal size={20} strokeWidth={iconStroke} aria-hidden="true" />
          </IconAction>,
        )}
      <div className="patient-journal-layout" hidden={Boolean(cardId)}>
        <div
          ref={filterCollapseRef}
          className="patient-filter-collapse"
          data-collapsed={!filtersVisible || undefined}
          inert={!filtersVisible ? true : undefined}
        >
          <div className="patient-filter-collapse-inner">
            <Paper component="search" className="patient-controls" p="md" radius="lg" withBorder>
              <Stack gap="sm">
                <Group justify="space-between" align="center" wrap="nowrap">
                  <Title order={2} size="h4">
                    {t('Patients')}
                  </Title>
                  {writable && (
                    <Group gap="xs" wrap="nowrap">
                      <IconAction
                        label={t('Deleted cards')}
                        variant="subtle"
                        color="gray"
                        size={36}
                        onClick={() => setShowDeleted(true)}
                      >
                        <Archive size={18} strokeWidth={iconStroke} aria-hidden="true" />
                      </IconAction>
                      <IconAction label={t('Add patient')} variant="filled" size={36} onClick={() => setCreating(true)}>
                        <UserPlus size={18} strokeWidth={iconStroke} aria-hidden="true" />
                      </IconAction>
                    </Group>
                  )}
                </Group>
                <TextInput
                  label={t('Search patients')}
                  type="search"
                  placeholder={t('Name, record number or tag')}
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={search}
                  onChange={event => {
                    resetScrollToTop()
                    setSearch(event.currentTarget.value)
                  }}
                />
                <div className="patient-controls-options">
                  {mobile ? (
                    <NativeSelect
                      label={t('Patient filter')}
                      data={presets}
                      value={cohort}
                      onChange={event => {
                        resetScrollToTop()
                        setCohort(event.currentTarget.value as Cohort)
                      }}
                    />
                  ) : (
                    <SegmentedControl
                      aria-label={t('Patient filter')}
                      data={presets}
                      value={cohort}
                      onChange={val => {
                        resetScrollToTop()
                        setCohort(val as Cohort)
                      }}
                    />
                  )}
                  <div className="patient-sort">
                    <NativeSelect
                      label={t('Sort by')}
                      data={sortOptions.map(translate)}
                      value={sort}
                      onChange={event => {
                        const field = event.currentTarget.value as Sort
                        resetScrollToTop()
                        setSort(field)
                        setDirection(field === 'name' ? 'asc' : 'desc')
                      }}
                    />
                    <NativeSelect
                      label={t('Direction')}
                      data={[
                        { value: 'asc', label: t(directionLabels[sort].asc) },
                        { value: 'desc', label: t(directionLabels[sort].desc) },
                      ]}
                      value={direction}
                      onChange={event => {
                        resetScrollToTop()
                        setDirection(event.currentTarget.value as PatientListQuery['direction'])
                      }}
                    />
                  </div>
                </div>
                <Group justify="space-between" align="center" wrap="nowrap">
                  <Text size="sm" c="dimmed" role="status">
                    {list.isSuccess &&
                      t('patients', {
                        count: totalCards,
                        visible: number(matchedCards),
                        total: number(totalCards),
                      })}
                  </Text>
                  {(cohort !== 'all' || search) && (
                    <IconAction label={t('Reset filters (All)')} variant="subtle" size={32} onClick={resetFilters}>
                      <FunnelX size={16} strokeWidth={iconStroke} aria-hidden="true" />
                    </IconAction>
                  )}
                </Group>
              </Stack>
            </Paper>
          </div>
        </div>
        <div ref={scrollContainerRef} className="patient-list-scroll">
          {list.isPending && <LoadingState label={t('Loading patients')} variant="section" />}
          {list.isError && (
            <Alert color="red" role="alert">
              {list.error instanceof ApiError && list.error.status === 401
                ? t('Your session expired. Sign in again.')
                : t('Unable to load patients in this workspace.')}
            </Alert>
          )}
          {list.isSuccess &&
            (rows.length ? (
              <PatientVirtualList
                rows={rows}
                sort={sort}
                mobile={mobile}
                hidden={Boolean(cardId)}
                scrollRef={scrollContainerRef}
                hasMore={Boolean(list.hasNextPage)}
                loadingMore={list.isFetchingNextPage}
                loadMore={loadMore}
                onOpen={openPatient}
              />
            ) : (
              <Paper p="lg" withBorder radius="md">
                {t(totalCards ? 'No patients match this filter and search.' : 'This workspace has no patients.')}
              </Paper>
            ))}
        </div>
      </div>
      {showDeleted && <DeletedPatientCards workspaceId={id} close={() => setShowDeleted(false)} />}
      {creating && (
        <PersonPicker
          workspaceId={id}
          onClose={() => setCreating(false)}
          onSaved={async card => {
            await queryClient.invalidateQueries({ queryKey: ['workspace', id] })
            openCard(card)
          }}
        />
      )}
      {detail}
    </>
  )
}
