import { Avatar, Button, Divider, Group, Menu, Paper, Stack, Switch, Text, UnstyledButton } from '@mantine/core'
import {
  ArrowLeft,
  BookMarked,
  BookOpenText,
  Building2,
  ChevronRight,
  Contact,
  Info,
  Library,
  LogOut,
  Menu as MenuIcon,
  PanelLeft,
  Pencil,
  Plus,
  Puzzle,
  Settings as SettingsIcon,
  Users,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { Workspace, WorkspaceList } from '../api/client'
import type { PatientListDisplayOptions } from '../patients/patient-list-options'
import { specialtyViews } from '../specialties/profiles'
import { IconAction, iconStroke } from '../ui/icon-action'
import { WorkspaceDetails } from './workspace-details'

type IconName = 'current' | 'journals' | 'extensions' | 'panel' | 'menu' | 'back' | 'edit'

export function NavIcon({ name, size = 20 }: { name: IconName; size?: number }) {
  const props = { size, strokeWidth: iconStroke, 'aria-hidden': true as const }
  switch (name) {
    case 'current':
      return <BookOpenText {...props} />
    case 'journals':
      return <Library {...props} />
    case 'extensions':
      return <Puzzle {...props} />
    case 'panel':
      return <PanelLeft {...props} />
    case 'menu':
      return <MenuIcon {...props} />
    case 'back':
      return <ArrowLeft {...props} />
    case 'edit':
      return <Pencil {...props} />
  }
}

export function NavAction({
  icon,
  label,
  onClick,
  active,
  expanded,
  className,
  tooltipPosition = 'right',
}: {
  icon: IconName
  label: string
  onClick: () => void
  active?: boolean
  expanded?: boolean
  className?: string
  tooltipPosition?: 'right' | 'bottom' | 'left'
}) {
  return (
    <IconAction
      label={label}
      size={40}
      radius="md"
      variant={active ? 'light' : 'subtle'}
      color={active ? undefined : 'gray'}
      active={active}
      expanded={expanded}
      onClick={onClick}
      className={className}
      tooltipPosition={tooltipPosition}
    >
      <NavIcon name={icon} />
    </IconAction>
  )
}

function userInitials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(word => Array.from(word)[0])
    .join('')
    .toUpperCase()
}

export function AccountMenu({
  session,
  settings,
  about,
  signOut,
  pending,
  mobile,
  active,
}: {
  session: WorkspaceList
  settings: () => void
  about: () => void
  signOut: () => void
  pending: boolean
  mobile?: boolean
  active?: boolean
}) {
  const { t } = useTranslation()
  const initials = userInitials(session.name)

  if (mobile) {
    return (
      <Stack gap="xs" className="mobile-account">
        <Divider />
        <Group gap="sm" wrap="nowrap" px={4}>
          <Avatar size={36} radius="xl" color="medical" variant="light" aria-hidden="true">
            {initials || '?'}
          </Avatar>
          <div style={{ minWidth: 0, flex: 1 }}>
            <Text size="sm" fw={650} truncate>
              {session.name}
            </Text>
            <Text size="xs" c="dimmed" truncate>
              {session.email}
            </Text>
          </div>
        </Group>
        <Stack gap={2}>
          <ContextItem
            active={active}
            icon={<SettingsIcon size={18} strokeWidth={iconStroke} aria-hidden="true" />}
            onClick={settings}
          >
            {t('Settings')}
          </ContextItem>
          <ContextItem icon={<Info size={18} strokeWidth={iconStroke} aria-hidden="true" />} onClick={about}>
            {t('About')}
          </ContextItem>
          <ContextItem
            icon={<LogOut size={18} strokeWidth={iconStroke} aria-hidden="true" />}
            disabled={pending}
            onClick={signOut}
          >
            {t('Sign out')}
          </ContextItem>
        </Stack>
      </Stack>
    )
  }

  return (
    <Menu position="right-end" width={240} shadow="md" zIndex={150} withinPortal>
      <Menu.Target>
        <UnstyledButton className="account-button" aria-label={t('User menu')} data-active={active || undefined}>
          <span aria-hidden="true">{initials || '?'}</span>
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>
          <Text fw={650} size="sm" truncate>
            {session.name}
          </Text>
          <Text c="dimmed" size="xs" truncate>
            {session.email}
          </Text>
        </Menu.Label>
        <Menu.Divider />
        <Menu.Item
          leftSection={<SettingsIcon size={16} strokeWidth={iconStroke} aria-hidden="true" />}
          onClick={settings}
        >
          {t('Settings')}
        </Menu.Item>
        <Menu.Item leftSection={<Info size={16} strokeWidth={iconStroke} aria-hidden="true" />} onClick={about}>
          {t('About')}
        </Menu.Item>
        <Menu.Item
          leftSection={<LogOut size={16} strokeWidth={iconStroke} aria-hidden="true" />}
          onClick={signOut}
          disabled={pending}
        >
          {t('Sign out')}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  )
}

export function ContextItem({
  children,
  onClick,
  active,
  icon,
  trailing,
  disabled,
}: {
  children: ReactNode
  onClick: () => void
  active?: boolean
  icon?: ReactNode
  trailing?: ReactNode
  disabled?: boolean
}) {
  return (
    <UnstyledButton
      type="button"
      className="context-item"
      onClick={onClick}
      disabled={disabled}
      aria-current={active ? 'page' : undefined}
    >
      <span className="context-item-inner">
        {icon && <span className="context-item-icon">{icon}</span>}
        <span className="context-item-label">{children}</span>
        {trailing && <span className="context-item-trailing">{trailing}</span>}
      </span>
    </UnstyledButton>
  )
}

export function CurrentJournalPanel({
  workspace,
  patientsActive,
  openPatients,
  displayOptions,
  onDisplayOptionChange,
}: {
  workspace: Workspace
  patientsActive: boolean
  openPatients: () => void
  displayOptions: PatientListDisplayOptions
  onDisplayOptionChange: (name: string, enabled: boolean) => void
}) {
  const { t } = useTranslation()
  const controls = specialtyViews[workspace.specialty].journal.displayControls[workspace.defaultCaseType]
  return (
    <Stack gap="sm">
      <Text fw={650} className="workspace-name">
        {workspace.name}
      </Text>
      <Stack gap={4}>
        <ContextItem
          active={patientsActive}
          icon={<Users size={18} strokeWidth={iconStroke} aria-hidden="true" />}
          onClick={openPatients}
        >
          {t('Patients')}
        </ContextItem>
      </Stack>
      <Paper withBorder p="sm" radius="md" className="workspace-summary-card">
        <WorkspaceDetails workspace={workspace} />
      </Paper>
      {controls.map(({ name, label, defaultValue }) => (
        <Switch
          key={name}
          label={t(label)}
          checked={displayOptions[name] ?? defaultValue}
          onChange={event => onDisplayOptionChange(name, event.currentTarget.checked)}
        />
      ))}
    </Stack>
  )
}

export function JournalDirectory({
  workspaces,
  activeId,
  editingId,
  clinicsActive,
  dictionariesActive,
  peopleActive,
  mayWrite,
  isRegistryAdmin,
  switching,
  layout = 'sidebar',
  open,
  edit,
  create,
  clinics,
  dictionaries,
  people,
}: {
  workspaces: Workspace[]
  activeId?: string | null
  editingId?: string | null
  clinicsActive: boolean
  dictionariesActive: boolean
  peopleActive: boolean
  mayWrite: boolean
  isRegistryAdmin: boolean
  switching: boolean
  layout?: 'sidebar' | 'page'
  open: (id: string) => void
  edit: (id: string) => void
  create: () => void
  clinics: () => void
  dictionaries: () => void
  people: () => void
}) {
  const { t } = useTranslation()
  const isPage = layout === 'page'

  return (
    <Stack gap="md" className={isPage ? 'workspace-directory-page' : undefined}>
      {mayWrite && (
        <Button
          variant="filled"
          leftSection={<Plus size={16} strokeWidth={iconStroke} aria-hidden="true" />}
          onClick={create}
          fullWidth={!isPage}
          style={isPage ? { alignSelf: 'flex-start' } : undefined}
        >
          {t('Create journal')}
        </Button>
      )}
      {workspaces.length > 0 ? (
        <ul className={isPage ? 'workspace-directory workspace-directory-cards' : 'workspace-directory'}>
          {workspaces.map(workspace => {
            const isCurrent = workspace.id === activeId
            return (
              <li
                key={workspace.id}
                className="workspace-directory-row"
                data-active={isCurrent || undefined}
                data-editing={editingId === workspace.id || undefined}
              >
                <UnstyledButton
                  type="button"
                  className="journal-item"
                  aria-current={isCurrent ? 'true' : undefined}
                  disabled={switching}
                  onClick={() => open(workspace.id)}
                >
                  <Group gap={8} wrap="nowrap">
                    <Text fw={600} size="sm" truncate>
                      {workspace.name}
                    </Text>
                    {isCurrent && <span className="journal-current-dot" title={t('Current journal')} />}
                  </Group>
                  <Text size="xs" c="dimmed" truncate>
                    {workspace.clinic?.name ?? t('Independent practice')}
                  </Text>
                </UnstyledButton>
                {mayWrite && (
                  <NavAction
                    icon="edit"
                    label={t('Edit journal {{name}}', { name: workspace.name })}
                    tooltipPosition="left"
                    onClick={() => edit(workspace.id)}
                    className="workspace-inline-edit"
                  />
                )}
              </li>
            )
          })}
        </ul>
      ) : (
        <Paper withBorder p="md" radius="md">
          <Text size="sm" c="dimmed">
            {t(
              mayWrite ? 'Create a journal to start working with patient records.' : 'You have no assigned workspace.',
            )}
          </Text>
        </Paper>
      )}
      {mayWrite && (
        <div className="context-directory-links">
          <ContextItem
            active={clinicsActive}
            icon={<Building2 size={18} strokeWidth={iconStroke} aria-hidden="true" />}
            trailing={isPage ? <ChevronRight size={16} strokeWidth={iconStroke} aria-hidden="true" /> : undefined}
            onClick={clinics}
          >
            {t('Clinics')}
          </ContextItem>
          <ContextItem
            active={dictionariesActive}
            icon={<BookMarked size={18} strokeWidth={iconStroke} aria-hidden="true" />}
            trailing={isPage ? <ChevronRight size={16} strokeWidth={iconStroke} aria-hidden="true" /> : undefined}
            onClick={dictionaries}
          >
            {t('Dictionaries')}
          </ContextItem>
          {isRegistryAdmin && (
            <ContextItem
              active={peopleActive}
              icon={<Contact size={18} strokeWidth={iconStroke} aria-hidden="true" />}
              trailing={isPage ? <ChevronRight size={16} strokeWidth={iconStroke} aria-hidden="true" /> : undefined}
              onClick={people}
            >
              {t('Patient registry')}
            </ContextItem>
          )}
        </div>
      )}
    </Stack>
  )
}
