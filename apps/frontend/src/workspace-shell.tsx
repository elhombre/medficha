import { Alert, Button, Divider, Drawer, Group, Modal, Paper, Stack, Text, Title } from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BookOpenText, ChevronRight, Library, Palette, Puzzle, User } from 'lucide-react'
import { lazy, type ReactNode, Suspense, useCallback, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import {
  matchPath,
  Navigate,
  Route,
  Routes,
  useBeforeUnload,
  useLocation,
  useMatch,
  useNavigate,
  useParams,
} from 'react-router'
import { api, type Workspace, type WorkspaceList } from './api/client'
import { errorLabel, UnsavedChanges } from './editor'
import type { RenderPatientHeader } from './patients/patient-details'
import { JournalStateContext, PatientJournal } from './patients/patient-journal'
import {
  type PatientListDisplayOptions,
  readPatientListDisplayOptions,
  savePatientListDisplayOptions,
} from './patients/patient-list-options'
import { AboutDialog } from './ui/about-dialog'
import { iconStroke } from './ui/icon-action'
import { LoadingState } from './ui/loading-state'
import { ScrollableHeading } from './ui/scrollable-heading'
import {
  AccountMenu,
  ContextItem,
  CurrentJournalPanel,
  JournalDirectory,
  NavAction,
} from './workspaces/workspace-navigation'

const PersonEditor = lazy(() => import('./patients/person-editor').then(m => ({ default: m.PersonEditor })))
const DictionaryDirectory = lazy(() =>
  import('./references/references').then(m => ({ default: m.DictionaryDirectory })),
)
const Settings = lazy(() => import('./settings').then(m => ({ default: m.Settings })))
const ClinicDirectory = lazy(() => import('./workspaces/workspace-admin').then(m => ({ default: m.ClinicDirectory })))
const WorkspaceForm = lazy(() => import('./workspaces/workspace-admin').then(m => ({ default: m.WorkspaceForm })))

export const sessionKey = ['workspaces'] as const
const journalRoute = '/workspaces/:id/patients/:cardId?'
const journalPath = (id: string) => `/workspaces/${id}/patients`
const catalog = '/journals'
const extensions = '/extensions'
const settingsPath = '/settings'

function RouteLoader() {
  const { t } = useTranslation()
  return <LoadingState label={t('Loading')} variant="page" />
}

function WorkspacePage({
  session,
  mobile,
  displayOptions,
  renderHeader,
  renderListHeaderAction,
  openRelated,
}: {
  session: WorkspaceList
  mobile: boolean
  displayOptions: PatientListDisplayOptions
  renderHeader: RenderPatientHeader
  renderListHeaderAction: (content: ReactNode) => ReactNode
  openRelated: (workspaceId: string, cardId: string) => void
}) {
  const { t } = useTranslation()
  const { id = '', cardId } = useParams()
  const opening = useQuery({ queryKey: ['workspace', id], queryFn: () => api.workspace(id) })
  if (opening.isPending) return <LoadingState label={t('Opening workspace')} variant="page" />
  if (opening.error)
    return (
      <Alert color="red" role="alert">
        {t(errorLabel(opening.error, 'Unable to open the workspace.'))}
      </Alert>
    )
  return (
    <PatientJournal
      key={id}
      workspace={opening.data}
      cardId={cardId}
      mobile={mobile}
      writable={session.role === 'doctor'}
      displayOptions={displayOptions}
      renderHeader={renderHeader}
      renderListHeaderAction={renderListHeaderAction}
      openRelated={openRelated}
    />
  )
}

export function WorkspaceShell({ session }: { session: WorkspaceList }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()
  const mobile = Boolean(useMediaQuery('(max-width: 55.99em)', undefined, { getInitialValueInEffect: false }))
  const doctor = session.role === 'doctor'
  const registered = session.isRegistryAdmin
  const journal = useMatch(journalRoute)
  const editingId = useMatch('/journals/:id/edit')?.params.id
  const creating = location.pathname === '/journals/new'
  const managingClinics = location.pathname === '/journals/clinics'
  const managingDictionaries = location.pathname === '/journals/dictionaries'
  const peopleMatch = useMatch('/people/:personId?')
  const managingPeople = Boolean(peopleMatch)
  const personDetailOpen = Boolean(peopleMatch?.params.personId)
  const browsing = location.pathname === catalog
  const settingsRoute = useMatch('/settings/:section?')
  const settingsSectionParam = settingsRoute?.params.section
  const validSettingsSection =
    !settingsSectionParam ||
    settingsSectionParam === 'profile' ||
    settingsSectionParam === 'interface' ||
    settingsSectionParam === 'journal'
  const appearance = settingsSectionParam === 'interface'
  const journalSettings = settingsSectionParam === 'journal'
  const extensionsRoute = useMatch('/extensions/:extension?')
  const max = extensionsRoute?.params.extension === 'max'
  const browsingExtensions = doctor && location.pathname === extensions

  const context = settingsRoute
    ? 'settings'
    : extensionsRoute
      ? 'extensions'
      : browsing || editingId || creating || managingClinics || managingDictionaries || managingPeople
        ? 'journals'
        : 'current'

  const journalVisible = Boolean(journal || (!mobile && (browsing || browsingExtensions)))
  const lastJournal = useRef<{ id: string; location: typeof location } | null>(null)
  const activeId = journal?.params.id ?? lastJournal.current?.id ?? session.selectedWorkspaceId
  const active = session.workspaces.find(item => item.id === activeId)
  const editing = session.workspaces.find(item => item.id === editingId)
  const journalLocation = journal
    ? location
    : (lastJournal.current?.location ?? (active ? journalPath(active.id) : null))
  const currentPath =
    typeof journalLocation === 'string'
      ? journalLocation
      : journalLocation && journalLocation.pathname + journalLocation.search
  const journalPathname = typeof journalLocation === 'string' ? journalLocation : journalLocation?.pathname
  const journalOpen = journalVisible && journalLocation !== null
  const cardOpen = Boolean(journalOpen && journalPathname && matchPath(journalRoute, journalPathname)?.params.cardId)
  const listOpen = journalOpen && !cardOpen
  const customHeaderActive = cardOpen || personDetailOpen

  const [customHeaderTarget, setCustomHeaderTarget] = useState<HTMLDivElement | null>(null)
  const [headerActionsTarget, setHeaderActionsTarget] = useState<HTMLDivElement | null>(null)
  const [expanded, setExpanded] = useState(true)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  const [displayOptionsByJournal, setDisplayOptionsByJournal] = useState<
    Partial<Record<string, PatientListDisplayOptions>>
  >({})
  const displayOptions = activeId ? (displayOptionsByJournal[activeId] ?? readPatientListDisplayOptions(activeId)) : {}
  const [disposition, setDisposition] = useState<{ proceed: () => void } | null>(null)
  const dirty = useRef(new Set<symbol>())
  const journalStates = useRef(new Map())
  const register = useCallback((key: symbol, dirtyForm: boolean) => {
    if (dirtyForm) dirty.current.add(key)
    else dirty.current.delete(key)
  }, [])
  useBeforeUnload(
    useCallback(event => {
      if (dirty.current.size) {
        event.preventDefault()
        event.returnValue = ''
      }
    }, []),
  )

  const previousScroll = useRef(0)
  const onJournalSurface = useRef(journalVisible)
  useLayoutEffect(() => {
    const id = journal?.params.id
    if (id) lastJournal.current = { id, location }
  }, [journal?.params.id, location])
  useLayoutEffect(() => {
    if (journalVisible !== onJournalSurface.current) {
      window.scrollTo(0, journalVisible ? previousScroll.current : 0)
      onJournalSurface.current = journalVisible
    }
  }, [journalVisible])

  function guard(proceed: () => void) {
    if (dirty.current.size) setDisposition({ proceed })
    else proceed()
  }

  const renderCustomHeader: RenderPatientHeader = (name, backLabel, back, rightActions) =>
    customHeaderTarget &&
    createPortal(
      <>
        <NavAction icon="back" label={backLabel} tooltipPosition="bottom" onClick={() => guard(back)} />
        {name ? (
          <ScrollableHeading key={location.pathname} text={name} />
        ) : (
          <span className="workspace-heading-spacer" />
        )}
        {rightActions && <div className="workspace-header-actions">{rightActions}</div>}
      </>,
      customHeaderTarget,
    )

  const renderListHeaderAction = (content: ReactNode) =>
    headerActionsTarget && createPortal(content, headerActionsTarget)

  function performNavigation(path: string) {
    if (journalVisible) previousScroll.current = window.scrollY
    setDrawerOpen(false)
    if (path !== location.pathname + location.search) navigate(path)
  }

  function go(path: string) {
    if (path === location.pathname + location.search) {
      setDrawerOpen(false)
      return
    }
    guard(() => performNavigation(path))
  }

  function showContext(path: string) {
    setExpanded(true)
    if (journalVisible && !mobile && (path === catalog || path === extensions)) performNavigation(path)
    else go(path)
  }

  function showCurrent() {
    setExpanded(true)
    const path = active && currentPath ? currentPath : catalog
    if (journalVisible && !mobile) performNavigation(path)
    else go(path)
  }

  const signOut = useMutation({
    mutationFn: api.signOut,
    onSuccess: async () => {
      await queryClient.cancelQueries()
      queryClient.removeQueries({ queryKey: ['workspace'] })
      queryClient.removeQueries({ queryKey: ['clinics'] })
      queryClient.removeQueries({ queryKey: ['references'] })
      queryClient.removeQueries({ queryKey: ['people'] })
      queryClient.setQueryData(sessionKey, null)
      navigate('/', { replace: true })
    },
  })
  const switching = useMutation({
    mutationFn: async ({ id, card }: { id: string; card?: string }) => {
      await api.selectWorkspace(id)
      return { id, card }
    },
    onSuccess: ({ id, card }) => {
      queryClient.setQueryData<WorkspaceList>(sessionKey, data => data && { ...data, selectedWorkspaceId: id })
      performNavigation(card ? `${journalPath(id)}/${card}` : journalPath(id))
    },
  })

  function afterSave(value: Workspace) {
    queryClient.setQueryData<WorkspaceList>(sessionKey, data => {
      if (!data) return data
      const workspaces = creating
        ? [...data.workspaces, value]
        : data.workspaces.map(item => (item.id === value.id ? value : item))
      return { ...data, workspaces, selectedWorkspaceId: creating ? value.id : data.selectedWorkspaceId }
    })
    queryClient.setQueryData(['workspace', value.id], value)
    if (creating) performNavigation(journalPath(value.id))
    else performNavigation(catalog)
  }

  const account = {
    session,
    pending: signOut.isPending,
    settings: () => {
      setExpanded(true)
      go(settingsPath)
    },
    about: () => {
      setDrawerOpen(false)
      setAboutOpen(true)
    },
    signOut: () => guard(() => signOut.mutate()),
    active: Boolean(settingsRoute),
  }
  const contextTitle = t(
    {
      current: 'Current journal',
      journals: 'Journals',
      extensions: 'Extensions',
      settings: 'Settings',
    }[context],
  )

  const journalDirectoryProps = {
    workspaces: session.workspaces,
    activeId,
    editingId,
    clinicsActive: managingClinics,
    dictionariesActive: managingDictionaries,
    peopleActive: managingPeople,
    mayWrite: doctor,
    isRegistryAdmin: registered,
    switching: switching.isPending,
    open: (id: string) => {
      if (id === activeId && currentPath) go(currentPath)
      else guard(() => switching.mutate({ id }))
    },
    edit: (id: string) => go(`${catalog}/${id}/edit`),
    create: () => go('/journals/new'),
    clinics: () => go('/journals/clinics'),
    dictionaries: () => go('/journals/dictionaries'),
    people: () => go('/people'),
  }

  const currentJournalPanel = active && (
    <CurrentJournalPanel
      workspace={active}
      patientsActive={Boolean(journal)}
      openPatients={showCurrent}
      displayOptions={displayOptions}
      onDisplayOptionChange={(name, enabled) => {
        const next = { ...displayOptions, [name]: enabled }
        setDisplayOptionsByJournal(previous => ({ ...previous, [active.id]: next }))
        savePatientListDisplayOptions(active.id, next)
      }}
    />
  )

  const contextContent =
    context === 'settings' ? (
      <Stack gap={4}>
        <ContextItem
          active={!appearance && !journalSettings}
          icon={<User size={18} strokeWidth={iconStroke} aria-hidden="true" />}
          onClick={() => go('/settings/profile')}
        >
          {t('Profile')}
        </ContextItem>
        <ContextItem
          active={appearance}
          icon={<Palette size={18} strokeWidth={iconStroke} aria-hidden="true" />}
          onClick={() => go('/settings/interface')}
        >
          {t('Interface')}
        </ContextItem>
        <ContextItem
          active={journalSettings}
          icon={<BookOpenText size={18} strokeWidth={iconStroke} aria-hidden="true" />}
          onClick={() => go('/settings/journal')}
        >
          {t('Journal')}
        </ContextItem>
      </Stack>
    ) : context === 'extensions' ? (
      doctor && (
        <ContextItem
          active={max}
          icon={<Puzzle size={18} strokeWidth={iconStroke} aria-hidden="true" />}
          onClick={() => go('/extensions/max')}
        >
          {t('Max signals')}
        </ContextItem>
      )
    ) : context === 'journals' ? (
      <JournalDirectory {...journalDirectoryProps} />
    ) : (
      currentJournalPanel
    )

  const mobileSettingsMenu = Boolean(mobile && settingsRoute && !settingsSectionParam)
  const settingsSection: 'menu' | 'profile' | 'interface' | 'journal' = mobileSettingsMenu
    ? 'menu'
    : appearance
      ? 'interface'
      : journalSettings
        ? 'journal'
        : 'profile'

  const workTitle = settingsRoute
    ? t(mobileSettingsMenu ? 'Settings' : appearance ? 'Interface' : journalSettings ? 'Journal' : 'Profile')
    : extensionsRoute && (mobile || !browsingExtensions)
      ? t(max ? 'Max signals' : 'Extensions')
      : managingPeople
        ? t('Patient registry')
        : managingClinics
          ? t('Clinics')
          : managingDictionaries
            ? t('Dictionaries')
            : creating
              ? t('New journal')
              : editingId
                ? (editing?.name ?? t('Journal settings'))
                : browsing && (mobile || !journalLocation)
                  ? t('Journals')
                  : (active?.name ?? contextTitle)

  function getHeaderBack(): { label: string; action: () => void } | null {
    if (customHeaderActive) return null
    if (creating || editingId || managingClinics || managingDictionaries || managingPeople) {
      return { label: t('Back to journals'), action: () => showContext(catalog) }
    }
    if (extensionsRoute && max) {
      return { label: t('Back to extensions'), action: () => showContext(extensions) }
    }
    if (settingsRoute) {
      if (mobile && settingsSectionParam) {
        return { label: t('Back to settings'), action: () => go(settingsPath) }
      }
      return {
        label: active ? t('Back to patients') : t('Back to journals'),
        action: showCurrent,
      }
    }
    if (mobile && (browsing || browsingExtensions) && active) {
      return { label: t('Back to patients'), action: showCurrent }
    }
    return null
  }

  const headerBack = getHeaderBack()
  const showMobileMenu =
    mobile && !customHeaderActive && !headerBack && (journalOpen || (!active && (browsing || browsingExtensions)))

  const forbidden =
    (!doctor && Boolean(creating || managingClinics || managingDictionaries || extensionsRoute)) ||
    (managingPeople && !registered) ||
    Boolean(editingId && (!editing || !doctor))
  const unknownRoute =
    (!journal && context === 'current') ||
    Boolean(extensionsRoute && !max && !browsingExtensions && doctor) ||
    Boolean(settingsRoute && !validSettingsSection)
  if (unknownRoute)
    return <Navigate replace to={settingsRoute ? settingsPath : active ? journalPath(active.id) : catalog} />

  return (
    <UnsavedChanges.Provider value={register}>
      <JournalStateContext.Provider value={journalStates.current}>
        <div className="workspace-shell" data-expanded={expanded || undefined}>
          <nav className="workspace-rail" aria-label={t('Main navigation')}>
            <NavAction
              icon="current"
              label={t('Current journal')}
              active={context === 'current'}
              onClick={showCurrent}
            />
            <NavAction
              icon="journals"
              label={t('Journals')}
              active={context === 'journals'}
              onClick={() => showContext(catalog)}
            />
            {doctor && (
              <NavAction
                icon="extensions"
                label={t('Extensions')}
                active={context === 'extensions'}
                onClick={() => showContext(extensions)}
              />
            )}
            <div className="account-anchor">
              <AccountMenu {...account} />
            </div>
          </nav>
          {expanded && (
            <aside className="workspace-context" aria-label={contextTitle}>
              <Group justify="space-between" wrap="nowrap" className="workspace-context-header">
                <Title order={2} size="h5" className="workspace-heading">
                  {contextTitle}
                </Title>
                <NavAction icon="panel" label={t('Collapse side panel')} expanded onClick={() => setExpanded(false)} />
              </Group>
              <div className="workspace-context-content">{contextContent}</div>
            </aside>
          )}
          <main className="workspace-main" data-list-open={listOpen || undefined}>
            <header className="workspace-header" data-journal-open={journalOpen || undefined}>
              {!expanded && (
                <div className="workspace-expand-toggle">
                  <NavAction
                    icon="panel"
                    label={t('Expand side panel')}
                    tooltipPosition="bottom"
                    expanded={false}
                    onClick={() => setExpanded(true)}
                  />
                </div>
              )}
              {customHeaderActive && <div className="workspace-custom-header" ref={setCustomHeaderTarget} />}
              {showMobileMenu && (
                <div className="workspace-mobile-toggle">
                  <NavAction
                    icon="menu"
                    label={t('Open navigation')}
                    tooltipPosition="bottom"
                    expanded={drawerOpen}
                    onClick={() => setDrawerOpen(true)}
                  />
                </div>
              )}
              {headerBack && (
                <NavAction icon="back" label={headerBack.label} tooltipPosition="bottom" onClick={headerBack.action} />
              )}
              {!customHeaderActive &&
                (mobile && listOpen ? (
                  <ScrollableHeading key={activeId} text={workTitle} />
                ) : (
                  <Title order={1} size="h4" className="workspace-heading" title={workTitle}>
                    {workTitle}
                  </Title>
                ))}
              {journalOpen && !cardOpen && <div className="workspace-header-actions" ref={setHeaderActionsTarget} />}
            </header>
            <div className="workspace-content">
              <Stack gap="md" className="workspace-content-stack">
                {signOut.error && (
                  <Alert color="red" role="alert">
                    {t(errorLabel(signOut.error, 'Unable to sign out. Try again.'))}
                  </Alert>
                )}
                {switching.error && (
                  <Alert color="red" role="alert">
                    {t(errorLabel(switching.error, 'Unable to switch workspaces.'))}
                  </Alert>
                )}
                {journalVisible && journalLocation && (
                  <Routes location={journalLocation}>
                    <Route
                      path={journalRoute}
                      element={
                        <WorkspacePage
                          session={session}
                          mobile={mobile}
                          displayOptions={displayOptions}
                          renderHeader={renderCustomHeader}
                          renderListHeaderAction={renderListHeaderAction}
                          openRelated={(id, card) => guard(() => switching.mutate({ id, card }))}
                        />
                      }
                    />
                  </Routes>
                )}
                {browsing && mobile && <JournalDirectory {...journalDirectoryProps} layout="page" />}
                {browsing && !mobile && !journalLocation && (
                  <Paper withBorder p="lg" radius="md" className="workspace-form">
                    <Stack gap="sm">
                      <Title order={2} size="h4">
                        {t(
                          session.workspaces.length
                            ? 'Choose a journal'
                            : doctor
                              ? 'Create your first journal'
                              : 'You have no assigned workspace.',
                        )}
                      </Title>
                      {doctor && !session.workspaces.length && (
                        <Text c="dimmed">{t('Create a journal to start working with patient records.')}</Text>
                      )}
                    </Stack>
                  </Paper>
                )}
                <Suspense fallback={<RouteLoader />}>
                  {creating && doctor && <WorkspaceForm save={afterSave} close={() => performNavigation(catalog)} />}
                  {editing && doctor && (
                    <WorkspaceForm
                      key={editing.id}
                      workspace={editing}
                      save={afterSave}
                      close={() => performNavigation(catalog)}
                    />
                  )}
                  {managingClinics && doctor && <ClinicDirectory admin={registered} />}
                  {managingDictionaries && doctor && (
                    <DictionaryDirectory admin={registered} workspaceId={active?.id} />
                  )}
                  {managingPeople && registered && (
                    <Routes>
                      <Route path="/people/:personId?" element={<PersonEditor renderHeader={renderCustomHeader} />} />
                    </Routes>
                  )}
                  {settingsRoute && (
                    <Settings
                      session={session}
                      section={settingsSection}
                      openSection={next => go(`/settings/${next}`)}
                    />
                  )}
                </Suspense>
                {forbidden ? (
                  <Alert color="red" role="alert">
                    {t('You do not have permission for this action.')}
                  </Alert>
                ) : null}
                {max && doctor && (
                  <Paper withBorder p="lg" radius="md" className="workspace-form">
                    <Stack gap="sm">
                      <Text>{t('Signals from Max chats about your patients and work.')}</Text>
                      <Text size="sm" c="dimmed">
                        {t('The Max extension is planned for a later release.')}
                      </Text>
                    </Stack>
                  </Paper>
                )}
                {browsingExtensions && (mobile || !journalLocation) && (
                  <Stack gap="xs" className="workspace-form">
                    <ContextItem
                      active={max}
                      icon={<Puzzle size={18} strokeWidth={iconStroke} aria-hidden="true" />}
                      trailing={<ChevronRight size={16} strokeWidth={iconStroke} aria-hidden="true" />}
                      onClick={() => go('/extensions/max')}
                    >
                      {t('Max signals')}
                    </ContextItem>
                  </Stack>
                )}
              </Stack>
            </div>
          </main>
        </div>
        <Drawer
          opened={mobile && drawerOpen}
          onClose={() => setDrawerOpen(false)}
          title={
            <Text component="span" className="drawer-brand-title">
              {t('MedFicha')}
            </Text>
          }
          size="min(21rem, 90vw)"
          zIndex={200}
          closeButtonProps={{ 'aria-label': t('Close navigation') }}
        >
          <Stack className="mobile-navigation">
            <Stack gap="md">
              {active && (
                <Stack gap="xs">
                  <Text size="xs" fw={650} tt="uppercase" c="dimmed" px={4}>
                    {t('Current journal')}
                  </Text>
                  {currentJournalPanel}
                </Stack>
              )}
              {active && <Divider />}
              <Stack gap={4}>
                <ContextItem
                  active={context === 'journals'}
                  icon={<Library size={18} strokeWidth={iconStroke} aria-hidden="true" />}
                  trailing={<ChevronRight size={16} strokeWidth={iconStroke} aria-hidden="true" />}
                  onClick={() => go(catalog)}
                >
                  {t('Journals')}
                </ContextItem>
                {doctor && (
                  <ContextItem
                    active={context === 'extensions'}
                    icon={<Puzzle size={18} strokeWidth={iconStroke} aria-hidden="true" />}
                    trailing={<ChevronRight size={16} strokeWidth={iconStroke} aria-hidden="true" />}
                    onClick={() => go(extensions)}
                  >
                    {t('Extensions')}
                  </ContextItem>
                )}
              </Stack>
            </Stack>
            <AccountMenu {...account} mobile />
          </Stack>
        </Drawer>
        <AboutDialog opened={aboutOpen} onClose={() => setAboutOpen(false)} />
        <Modal
          opened={Boolean(disposition)}
          onClose={() => setDisposition(null)}
          title={t('Unsaved changes')}
          centered
          zIndex={450}
          closeButtonProps={{ 'aria-label': t('Close') }}
        >
          <Stack>
            <Text>{t('Your changes will be discarded if you continue.')}</Text>
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setDisposition(null)}>
                {t('Return to form')}
              </Button>
              <Button
                color="red"
                onClick={() => {
                  disposition?.proceed()
                  setDisposition(null)
                }}
              >
                {t('Discard and continue')}
              </Button>
            </Group>
          </Stack>
        </Modal>
      </JournalStateContext.Provider>
    </UnsavedChanges.Provider>
  )
}
