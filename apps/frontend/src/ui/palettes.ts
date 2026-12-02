import {
  ActionIcon,
  Button,
  type CSSVariablesResolver,
  createTheme,
  defaultVariantColorsResolver,
  type MantineColorsTuple,
  type MantineThemeOverride,
  Modal,
  parseThemeColor,
  Switch,
} from '@mantine/core'

export const accentPalettes = ['pistachio', 'mint', 'eucalyptus', 'lavender', 'serenity'] as const
export type AccentPalette = (typeof accentPalettes)[number]

export const defaultAccentPalette: AccentPalette = 'pistachio'

export function isAccentPalette(value: string | null): value is AccentPalette {
  return (
    value === 'pistachio' || value === 'mint' || value === 'eucalyptus' || value === 'lavender' || value === 'serenity'
  )
}

type AccentSpec = {
  id: AccentPalette
  label: string
  swatch: string
  swatchCheck: string
  colors: MantineColorsTuple
  filled: {
    light: { bg: string; hover: string; color: string }
    dark: { bg: string; hover: string; color: string }
  }
  lightTint: { bg: string; hover: string; color: string }
  darkTint: { bg: string; hover: string; color: string }
}

export const accentPaletteList: readonly AccentSpec[] = [
  {
    id: 'pistachio',
    label: 'Pistachio',
    swatch: '#a4d4ae',
    swatchCheck: '#183520',
    colors: [
      '#eef7ef',
      '#dceddf',
      '#c1e1c8',
      '#a4d4ae',
      '#84c291',
      '#5ea36e',
      '#3f7d4e',
      '#32683f',
      '#265331',
      '#1a3b22',
    ],
    filled: {
      light: { bg: '#a4d4ae', hover: '#8fc79b', color: '#183520' },
      dark: { bg: '#8cc397', hover: '#79b586', color: '#102616' },
    },
    lightTint: { bg: '#d8eedd', hover: '#c6e5cd', color: '#1f4f2b' },
    darkTint: { bg: 'rgba(140, 195, 151, 0.16)', hover: 'rgba(140, 195, 151, 0.24)', color: '#bce4c4' },
  },
  {
    id: 'mint',
    label: 'Mint sage',
    swatch: '#92cdb9',
    swatchCheck: '#13342a',
    colors: [
      '#eaf7f2',
      '#d5efe6',
      '#b6e2d3',
      '#92cdb9',
      '#6fb9a1',
      '#4d9e85',
      '#2e7861',
      '#24634f',
      '#1b4f3f',
      '#13392d',
    ],
    filled: {
      light: { bg: '#92cdb9', hover: '#7dc0aa', color: '#13342a' },
      dark: { bg: '#7bc1aa', hover: '#68b29a', color: '#0e2820' },
    },
    lightTint: { bg: '#d2eee4', hover: '#bfe6d8', color: '#18523f' },
    darkTint: { bg: 'rgba(123, 193, 170, 0.16)', hover: 'rgba(123, 193, 170, 0.24)', color: '#a8dfd0' },
  },
  {
    id: 'eucalyptus',
    label: 'Eucalyptus',
    swatch: '#418568',
    swatchCheck: '#ffffff',
    colors: [
      '#ebf5f0',
      '#d6ebe0',
      '#b7dbc9',
      '#93c9af',
      '#6eb394',
      '#539b7b',
      '#418568',
      '#357157',
      '#2a5c46',
      '#1e4534',
    ],
    filled: {
      light: { bg: '#418568', hover: '#357157', color: '#ffffff' },
      dark: { bg: '#458a6c', hover: '#38765b', color: '#ffffff' },
    },
    lightTint: { bg: '#d4eadf', hover: '#c1e0d1', color: '#245741' },
    darkTint: { bg: 'rgba(83, 155, 123, 0.20)', hover: 'rgba(83, 155, 123, 0.28)', color: '#9fd4bc' },
  },
  {
    id: 'lavender',
    label: 'Lavender',
    swatch: '#7b6da6',
    swatchCheck: '#ffffff',
    colors: [
      '#f3f0fa',
      '#e5dff5',
      '#d1c6ec',
      '#b8a8e0',
      '#9e8bd1',
      '#8b79bd',
      '#7b6da6',
      '#6a5c94',
      '#574a7d',
      '#433863',
    ],
    filled: {
      light: { bg: '#7b6da6', hover: '#6a5c94', color: '#ffffff' },
      dark: { bg: '#7b6da6', hover: '#6a5c94', color: '#ffffff' },
    },
    lightTint: { bg: '#e3dcf5', hover: '#d5caee', color: '#483b6e' },
    darkTint: { bg: 'rgba(139, 121, 189, 0.22)', hover: 'rgba(139, 121, 189, 0.30)', color: '#c9bee8' },
  },
  {
    id: 'serenity',
    label: 'Sky blue',
    swatch: '#4e6ea4',
    swatchCheck: '#ffffff',
    colors: [
      '#f1f5fb',
      '#e2ebf7',
      '#c6d7ef',
      '#a4bfe5',
      '#84a5d6',
      '#698bc0',
      '#4e6ea4',
      '#415e90',
      '#364f7b',
      '#2a3f64',
    ],
    filled: {
      light: { bg: '#4e6ea4', hover: '#415e90', color: '#ffffff' },
      dark: { bg: '#4e6ea4', hover: '#415e90', color: '#ffffff' },
    },
    lightTint: { bg: '#dce7f7', hover: '#cbdcf3', color: '#324f80' },
    darkTint: { bg: 'rgba(105, 139, 192, 0.20)', hover: 'rgba(105, 139, 192, 0.28)', color: '#a4bfe5' },
  },
]

const accentById = new Map<AccentPalette, AccentSpec>(accentPaletteList.map(item => [item.id, item]))
const themeCache = new Map<AccentPalette, MantineThemeOverride>()
const resolverCache = new Map<AccentPalette, CSSVariablesResolver>()

function spec(accent: AccentPalette): AccentSpec {
  return accentById.get(accent) ?? accentPaletteList[0]
}

export function getAccentTheme(accent: AccentPalette): MantineThemeOverride {
  const cached = themeCache.get(accent)
  if (cached) return cached
  const current = spec(accent)
  const created = createTheme({
    primaryColor: 'medical',
    primaryShade: { light: 6, dark: 6 },
    colors: { medical: current.colors },
    defaultRadius: 'md',
    variantColorResolver: input => {
      const parsed = parseThemeColor({ color: input.color || input.theme.primaryColor, theme: input.theme })
      if (
        input.variant === 'filled' &&
        parsed.isThemeColor &&
        parsed.color === 'medical' &&
        parsed.shade === undefined
      ) {
        return {
          background: 'var(--medficha-filled-bg)',
          hover: 'var(--medficha-filled-hover)',
          color: 'var(--medficha-filled-color)',
          border: '1px solid transparent',
        }
      }
      return defaultVariantColorsResolver(input)
    },
    components: {
      Button: Button.extend({
        defaultProps: {
          variant: 'filled',
        },
      }),
      ActionIcon: ActionIcon.extend({
        defaultProps: {
          variant: 'filled',
        },
      }),
      Modal: Modal.extend({
        defaultProps: {
          radius: 'lg',
        },
      }),
      Switch: Switch.extend({
        defaultProps: {
          withThumbIndicator: false,
        },
      }),
    },
  })
  themeCache.set(accent, created)
  return created
}

export function getAccentCssVariablesResolver(accent: AccentPalette): CSSVariablesResolver {
  const cached = resolverCache.get(accent)
  if (cached) return cached
  const current = spec(accent)
  const resolver: CSSVariablesResolver = () => ({
    variables: {},
    light: {
      '--medficha-filled-bg': current.filled.light.bg,
      '--medficha-filled-hover': current.filled.light.hover,
      '--medficha-filled-color': current.filled.light.color,
      '--mantine-color-medical-light': current.lightTint.bg,
      '--mantine-color-medical-light-hover': current.lightTint.hover,
      '--mantine-color-medical-light-color': current.lightTint.color,
    },
    dark: {
      '--medficha-filled-bg': current.filled.dark.bg,
      '--medficha-filled-hover': current.filled.dark.hover,
      '--medficha-filled-color': current.filled.dark.color,
      '--mantine-color-medical-light': current.darkTint.bg,
      '--mantine-color-medical-light-hover': current.darkTint.hover,
      '--mantine-color-medical-light-color': current.darkTint.color,
    },
  })
  resolverCache.set(accent, resolver)
  return resolver
}
