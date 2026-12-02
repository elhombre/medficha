import '@mantine/core/styles.css'
import './styles.css'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { App } from './app'
import { initializeLanguage } from './i18n'
import { getAccentCssVariablesResolver, getAccentTheme } from './ui/palettes'
import { initializePreferences, useAccentPalette } from './ui/preferences'

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

function Root() {
  const [accent] = useAccentPalette()
  return (
    <MantineProvider
      theme={getAccentTheme(accent)}
      cssVariablesResolver={getAccentCssVariablesResolver(accent)}
      defaultColorScheme="auto"
    >
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </QueryClientProvider>
    </MantineProvider>
  )
}

const root = document.getElementById('root')
if (!root) throw new Error('Missing the root element.')

initializePreferences()
await initializeLanguage()
createRoot(root).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
