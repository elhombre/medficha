import { Alert, Group, Input, Paper, Select, Stack, Text, TextInput, Title } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { Archive, ChevronRight, FunnelX, SlidersHorizontal, UserPlus } from 'lucide-react'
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
import { ApiError, api, type PatientListProfileFilters, type PatientListQuery, type Workspace } from '../api/client'
import { number } from '../i18n'
import { specialtyViews } from '../specialties/profiles'
import { IconAction, iconStroke } from '../ui/icon-action'
import { LoadingState } from '../ui/loading-state'
import { useAutoHideFilters } from '../ui/preferences'
import { DeletedPatientCards } from './deleted-patients'
import { PatientDetails, type RenderPatientHeader } from './patient-details'
import type { PatientListDisplayOptions } from './patient-list-options'
import { type PatientRow, PatientVirtualList } from './patient-virtual-list'
import { PersonPicker } from './person-picker'

type Cohort = PatientListQuery['cohort']
type Sort = PatientListQuery['sort']
type JournalState = {
  cohort: Cohort
  search: string
  sort: Sort
  direction: PatientListQuery['direction']
  profileFilters: PatientListProfileFilters
  scroll: number
}
export const JournalStateContext = createContext(new Map<string, JournalState>())

const pageSize = 50
const filterTransitionLockMs = 280
const filterScrollThreshold = 24

export function PatientJournal({
  workspace,
  cardId,
  mobile,
  writable,
  displayOptions,
  renderHeader,
  renderListHeaderAction,
  openRelated,
}: {
  workspace: Workspace
  cardId?: string
  mobile: boolean
  writable: boolean
  displayOptions: PatientListDisplayOptions
  renderHeader: RenderPatientHeader
  renderListHeaderAction: (content: ReactNode) => ReactNode
  openRelated: (workspaceId: string, cardId: string) => void
}) {
  const { t } = useTranslation()
  const [autoHideFilters] = useAutoHideFilters()
  const [creating, setCreating] = useState(false)
  const [showDeleted, setShowDeleted] = useState(false)
  const [filterCollapse, setFilterCollapse] = useState<'manual' | 'auto' | null>(null)
  const filtersVisible = filterCollapse === null
  const filtersVisibleRef = useRef(filtersVisible)
  filtersVisibleRef.current = filtersVisible

  const filterCollapseRef = useRef<HTMLDivElement>(null)
  const scrollContainerRef = useRef<HTMLElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const lastScrollTopRef = useRef(0)
  const scrollDeltaRef = useRef(0)
  const transitionLockUntilRef = useRef(0)

  const queryClient = useQueryClient()
  const { id, specialty, defaultCaseType } = workspace
  const journalView = specialtyViews[specialty].journal
  const presets = journalView.presets[defaultCaseType]
  const journalSorts = journalView.sorts[defaultCaseType]
  const filterControls = journalView.filters[defaultCaseType]
  const memory = useContext(JournalStateContext)
  const remembered = memory.get(id)
  const defaultCohort = presets[0].value
  const [selectedCohort, setCohort] = useState<Cohort>(remembered?.cohort ?? defaultCohort)
  const cohort = presets.some(option => option.value === selectedCohort) ? selectedCohort : defaultCohort
  const [search, setSearch] = useState(remembered?.search ?? '')
  const [debouncedSearch] = useDebouncedValue(search, 200)
  const [selectedSort, setSort] = useState<Sort>(remembered?.sort ?? 'name')
  const [selectedDirection, setDirection] = useState<PatientListQuery['direction']>(remembered?.direction ?? 'asc')
  const [profileFilters, setProfileFilters] = useState<PatientListProfileFilters>(remembered?.profileFilters ?? {})
  const [draftFilters, setDraftFilters] = useState(profileFilters)
  const availableSorts = journalSorts.filter(option => !option.cohorts || option.cohorts.includes(cohort))
  const selectedOption = availableSorts.find(option => option.value === selectedSort)
  const sortOption = selectedOption ?? availableSorts[0]
  const sort = sortOption.value
  const direction = selectedOption ? selectedDirection : sortOption.initialDirection
  const navigate = useNavigate()
  const location = useLocation()
  const scrollPosition = useRef<number | null>(remembered?.scroll ?? null)
  const listPath = `/workspaces/${id}/patients`
  const selectedObservation = new URLSearchParams(location.search).get('observation')
  const query = useMemo(
    () => ({
      cohort,
      search: search ? debouncedSearch.trim() : '',
      sort,
      direction,
      filters: filterControls ? profileFilters : undefined,
    }),
    [cohort, debouncedSearch, direction, filterControls, profileFilters, search, sort],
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
  const hasProfileFilter = Boolean(filterControls && Object.values(profileFilters).some(Boolean))
  const hasDraftFilter = Boolean(filterControls && Object.values(draftFilters).some(Boolean))
  const hasCustomFilter =
    hasProfileFilter || Boolean(search.trim()) || cohort !== defaultCohort || sort !== 'name' || direction !== 'asc'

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
        lastScrollTopRef.current = container.scrollTop
      }
      apply()
      const frame = requestAnimationFrame(() => {
        apply()
        // A list coming out of display:none can keep its scrollTop without emitting a scroll event.
        scrollContainerRef.current?.dispatchEvent(new Event('scroll'))
      })
      return () => cancelAnimationFrame(frame)
    }
  }, [cardId, list.isSuccess])

  useEffect(() => {
    const scroll =
      !cardId && list.isSuccess ? (scrollContainerRef.current?.scrollTop ?? 0) : (memory.get(id)?.scroll ?? 0)
    memory.set(id, { cohort, search, sort, direction, profileFilters, scroll })
  }, [cardId, cohort, direction, id, list.isSuccess, memory, profileFilters, search, sort])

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
        memory.set(id, { cohort, search, sort, direction, profileFilters, scroll: currentTop })
      }

      if (!autoHideFilters) return
      if (Date.now() < transitionLockUntilRef.current) return

      if (currentTop <= 2) {
        scrollDeltaRef.current = 0
        if (!filtersVisibleRef.current && delta < 0) setFilterCollapse(null)
        return
      }

      if (!filtersVisibleRef.current || delta <= 0) {
        scrollDeltaRef.current = 0
        return
      }

      scrollDeltaRef.current += delta
      const scrollLimit = container.scrollHeight - container.clientHeight
      if (scrollDeltaRef.current < filterScrollThreshold && currentTop < scrollLimit - 1) return

      scrollDeltaRef.current = 0
      if (filterCollapseRef.current?.contains(document.activeElement)) {
        container.focus({ preventScroll: true })
      }
      setFilterCollapse('auto')
    }

    container.addEventListener('scroll', onScroll, { passive: true })
    return () => container.removeEventListener('scroll', onScroll)
  }, [autoHideFilters, cardId, cohort, direction, id, list.isSuccess, memory, profileFilters, search, sort])

  function toggleFilters() {
    transitionLockUntilRef.current = Date.now() + filterTransitionLockMs
    scrollDeltaRef.current = 0
    setFilterCollapse(current => (current === null ? 'manual' : null))
  }

  function resetScrollToTop() {
    scrollPosition.current = null
    scrollDeltaRef.current = 0
    lastScrollTopRef.current = 0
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

  function changeCohort(nextCohort: Cohort) {
    resetScrollToTop()
    setCohort(nextCohort)
    if (sortOption.cohorts && !sortOption.cohorts.includes(nextCohort)) {
      setSort(journalSorts[0].value)
      setDirection(journalSorts[0].initialDirection)
    }
  }

  function changeSearch(value: string) {
    resetScrollToTop()
    setSearch(value)
  }

  function resetFilters() {
    changeCohort('all')
    setSearch('')
    setDraftFilters({})
    setProfileFilters({})
  }

  function changeProfileFilters(next: PatientListProfileFilters) {
    setDraftFilters(next)
    if (!filterControls?.valid(next)) return
    resetScrollToTop()
    setProfileFilters(next)
  }

  const translate = <Value extends string>({ value, label }: { value: Value; label: string }) => ({
    value,
    label: t(label),
  })
  const translatedPresets = presets.map(translate)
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
                  ref={searchInputRef}
                  className="patient-search"
                  label={t('Search patients')}
                  type="search"
                  placeholder={t('Name, record number or tag')}
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={search}
                  onChange={event => changeSearch(event.currentTarget.value)}
                  rightSection={
                    search && (
                      <Input.ClearButton
                        aria-label={t('Clear patient search')}
                        onClick={() => {
                          changeSearch('')
                          searchInputRef.current?.focus()
                        }}
                      />
                    )
                  }
                />
                <div className="patient-controls-options">
                  <Select<Cohort>
                    className="patient-cohort"
                    label={t('Patient filter')}
                    data={translatedPresets}
                    value={cohort}
                    allowDeselect={false}
                    onChange={value => {
                      if (value) changeCohort(value)
                    }}
                  />
                  <div className="patient-sort">
                    <Select<Sort>
                      label={t('Sort by')}
                      data={availableSorts.map(translate)}
                      value={sort}
                      allowDeselect={false}
                      onChange={value => {
                        const option = availableSorts.find(item => item.value === value)
                        if (!option) return
                        resetScrollToTop()
                        setSort(option.value)
                        setDirection(option.initialDirection)
                      }}
                    />
                    <Select<PatientListQuery['direction']>
                      label={t('Direction')}
                      data={[
                        { value: 'asc', label: t(sortOption.directions.asc) },
                        { value: 'desc', label: t(sortOption.directions.desc) },
                      ]}
                      value={direction}
                      allowDeselect={false}
                      onChange={value => {
                        if (!value) return
                        resetScrollToTop()
                        setDirection(value)
                      }}
                    />
                  </div>
                </div>
                {filterControls && (
                  <details className="patient-additional-filters">
                    <summary>
                      <ChevronRight size={16} strokeWidth={iconStroke} aria-hidden="true" />
                      <Text component="span" size="sm" fw={500}>
                        {t('Additional filters')}
                      </Text>
                      {hasProfileFilter && (
                        <Text component="span" size="xs" c="dimmed" className="patient-additional-summary">
                          <filterControls.Summary workspaceId={id} filters={profileFilters} />
                        </Text>
                      )}
                    </summary>
                    <div className="patient-additional-fields">
                      <filterControls.Fields
                        workspaceId={id}
                        mobile={mobile}
                        filters={draftFilters}
                        onFiltersChange={changeProfileFilters}
                        onFocusResults={() => scrollContainerRef.current?.focus({ preventScroll: true })}
                      />
                    </div>
                  </details>
                )}
                <Group justify="space-between" align="center" wrap="nowrap">
                  <Text size="sm" c="dimmed" role="status">
                    {list.isSuccess &&
                      t('patients', {
                        count: totalCards,
                        visible: number(matchedCards),
                        total: number(totalCards),
                      })}
                  </Text>
                  {(cohort !== 'all' || search || hasDraftFilter) && (
                    <IconAction label={t('Reset filters (All)')} variant="subtle" size={32} onClick={resetFilters}>
                      <FunnelX size={16} strokeWidth={iconStroke} aria-hidden="true" />
                    </IconAction>
                  )}
                </Group>
              </Stack>
            </Paper>
          </div>
        </div>
        <section
          ref={scrollContainerRef}
          className="patient-list-scroll"
          data-auto-collapsed={filterCollapse === 'auto' || undefined}
          aria-label={t('Patients')}
          tabIndex={-1}
        >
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
                view={journalView.rows[defaultCaseType]}
                displayOptions={displayOptions}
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
        </section>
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
