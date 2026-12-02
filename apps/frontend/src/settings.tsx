import {
  Group,
  NativeSelect,
  Paper,
  Slider,
  Stack,
  Switch,
  Text,
  UnstyledButton,
  useMantineColorScheme,
} from '@mantine/core'
import { BookOpenText, Check, ChevronRight, Palette, User } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { WorkspaceList } from './api/client'
import { LanguageSelect } from './i18n/language-select'
import { ClinicalStatus } from './patients/clinical-status'
import { iconStroke } from './ui/icon-action'
import { accentPaletteList } from './ui/palettes'
import {
  type TextScale,
  textScales,
  useAccentPalette,
  useAutoHideFilters,
  useFieldHelpText,
  useTextScale,
} from './ui/preferences'

const themes = { auto: 'System', light: 'Light', dark: 'Dark' } as const

export function Settings({
  session,
  section,
  openSection,
}: {
  session: WorkspaceList
  section: 'menu' | 'profile' | 'interface' | 'journal'
  openSection: (next: 'profile' | 'interface' | 'journal') => void
}) {
  const { t } = useTranslation()
  const { colorScheme, setColorScheme } = useMantineColorScheme()
  const [accent, setAccent] = useAccentPalette()
  const [autoHideFilters, setAutoHideFilters] = useAutoHideFilters()
  const [showHelpText, setShowHelpText] = useFieldHelpText()
  const [textScale, setTextScale] = useTextScale()

  if (section === 'menu') {
    return (
      <Stack gap="xs" className="workspace-form">
        <UnstyledButton type="button" className="settings-menu-row" onClick={() => openSection('profile')}>
          <Group gap="sm" wrap="nowrap" style={{ minWidth: 0, flex: 1 }}>
            <User size={20} strokeWidth={iconStroke} aria-hidden="true" className="settings-menu-icon" />
            <div style={{ minWidth: 0, flex: 1 }}>
              <Text fw={600} size="sm">
                {t('Profile')}
              </Text>
              <Text size="xs" c="dimmed" truncate>
                {session.name} · {session.email}
              </Text>
            </div>
          </Group>
          <ChevronRight size={18} strokeWidth={iconStroke} aria-hidden="true" className="settings-menu-chevron" />
        </UnstyledButton>
        <UnstyledButton type="button" className="settings-menu-row" onClick={() => openSection('interface')}>
          <Group gap="sm" wrap="nowrap" style={{ minWidth: 0, flex: 1 }}>
            <Palette size={20} strokeWidth={iconStroke} aria-hidden="true" className="settings-menu-icon" />
            <div style={{ minWidth: 0, flex: 1 }}>
              <Text fw={600} size="sm">
                {t('Interface')}
              </Text>
              <Text size="xs" c="dimmed" truncate>
                {t('Language')} · {t('Color theme')} · {t('Text size')}
              </Text>
            </div>
          </Group>
          <ChevronRight size={18} strokeWidth={iconStroke} aria-hidden="true" className="settings-menu-chevron" />
        </UnstyledButton>
        <UnstyledButton type="button" className="settings-menu-row" onClick={() => openSection('journal')}>
          <Group gap="sm" wrap="nowrap" style={{ minWidth: 0, flex: 1 }}>
            <BookOpenText size={20} strokeWidth={iconStroke} aria-hidden="true" className="settings-menu-icon" />
            <div style={{ minWidth: 0, flex: 1 }}>
              <Text fw={600} size="sm">
                {t('Journal')}
              </Text>
              <Text size="xs" c="dimmed" truncate>
                {t('Hide filters on scroll')}
              </Text>
            </div>
          </Group>
          <ChevronRight size={18} strokeWidth={iconStroke} aria-hidden="true" className="settings-menu-chevron" />
        </UnstyledButton>
      </Stack>
    )
  }

  return (
    <Paper withBorder p="lg" radius="md" className="workspace-form">
      {section === 'interface' ? (
        <Stack gap="lg">
          <LanguageSelect />
          <Switch
            label={t('Show field help as text')}
            checked={showHelpText}
            onChange={event => setShowHelpText(event.currentTarget.checked)}
          />
          <NativeSelect
            label={t('Color theme')}
            data={Object.entries(themes).map(([value, label]) => ({ value, label: t(label) }))}
            value={colorScheme}
            onChange={event => setColorScheme(event.currentTarget.value as keyof typeof themes)}
          />
          <Stack gap="xs">
            <Text size="sm" fw={500}>
              {t('Accent color')}
            </Text>
            <fieldset className="accent-palette-grid" aria-label={t('Accent color')}>
              {accentPaletteList.map(option => {
                const selected = accent === option.id
                return (
                  <UnstyledButton
                    key={option.id}
                    type="button"
                    className="accent-palette-option"
                    aria-pressed={selected}
                    onClick={() => setAccent(option.id)}
                  >
                    <span
                      className="accent-palette-swatch"
                      style={{ background: option.swatch, color: option.swatchCheck }}
                      aria-hidden="true"
                    >
                      {selected && <Check size={13} strokeWidth={2.5} />}
                    </span>
                    <span className="accent-palette-label">{t(option.label)}</span>
                  </UnstyledButton>
                )
              })}
            </fieldset>
          </Stack>
          <Stack gap="xs">
            <Group justify="space-between" align="baseline">
              <Text component="label" htmlFor="text-scale-slider" size="sm" fw={500}>
                {t('Text size')}
              </Text>
              <Text size="xs" c="dimmed">
                {textScale}%
              </Text>
            </Group>
            <div style={{ paddingInline: '0.5rem' }}>
              <Slider
                id="text-scale-slider"
                aria-label={t('Text size')}
                min={100}
                max={150}
                step={25}
                restrictToMarks
                label={null}
                value={textScale}
                onChange={val => {
                  if (val === 100 || val === 125 || val === 150) setTextScale(val as TextScale)
                }}
                marks={textScales.map(value => ({ value, label: `${value}%` }))}
                mb="md"
              />
            </div>
            <Paper withBorder p="sm" radius="md" className="text-scale-preview">
              <Stack gap={4}>
                <Group gap="xs" wrap="wrap">
                  <Text size="sm" fw={650}>
                    {t('Sample patient name')}
                  </Text>
                  <ClinicalStatus tone="active">{t('Under care')}</ClinicalStatus>
                </Group>
                <Text size="xs" c="dimmed">
                  {t('Sample patient summary')}
                </Text>
              </Stack>
            </Paper>
          </Stack>
        </Stack>
      ) : section === 'journal' ? (
        <Stack gap="lg">
          <Switch
            label={t('Hide filters on scroll')}
            description={t('Collapse the patient filter panel while scrolling down and reopen it at the top.')}
            checked={autoHideFilters}
            onChange={event => setAutoHideFilters(event.currentTarget.checked)}
          />
        </Stack>
      ) : (
        <dl className="settings-profile">
          <div>
            <Text component="dt" size="sm" c="dimmed">
              {t('Name')}
            </Text>
            <Text component="dd" m={0}>
              {session.name}
            </Text>
          </div>
          <div>
            <Text component="dt" size="sm" c="dimmed">
              {t('Email')}
            </Text>
            <Text component="dd" m={0}>
              {session.email}
            </Text>
          </div>
        </dl>
      )}
    </Paper>
  )
}
