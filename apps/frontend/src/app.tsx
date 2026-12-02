import { Alert, Button, Group, Paper, PasswordInput, Stack, TextInput, Title } from '@mantine/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { ApiError, api } from './api/client'
import { value } from './editor'
import { LanguageSelect } from './i18n/language-select'
import { BrandIcon } from './ui/brand-icon'
import { LoadingState } from './ui/loading-state'
import { sessionKey, WorkspaceShell } from './workspace-shell'

function SignIn() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [passwordVisible, setPasswordVisible] = useState(false)
  const signIn = useMutation({
    mutationFn: (fields: FormData) => api.signIn(value(fields, 'email'), value(fields, 'password')),
    onSuccess: async () => {
      navigate('/', { replace: true })
      await queryClient.invalidateQueries({ queryKey: sessionKey })
    },
  })
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    signIn.mutate(new FormData(event.currentTarget))
  }

  return (
    <main className="sign-in">
      <Paper className="sign-in-panel" shadow="sm" withBorder p="xl" radius="lg">
        <Stack gap="lg">
          <Group gap="md" wrap="nowrap">
            <BrandIcon />
            <Title order={1} size="h3" c="var(--mantine-primary-color-light-color)">
              {t('MedFicha')}
            </Title>
          </Group>
          <LanguageSelect />
          <form onSubmit={submit}>
            <Stack gap="md">
              <TextInput name="email" label={t('Email')} type="email" autoComplete="username" required />
              <PasswordInput
                name="password"
                label={t('Password')}
                autoComplete="current-password"
                required
                visible={passwordVisible}
                onVisibilityChange={setPasswordVisible}
                visibilityToggleButtonProps={{ 'aria-label': t(passwordVisible ? 'Hide password' : 'Show password') }}
              />
              {signIn.error && (
                <Alert color="red" role="alert">
                  {t(
                    signIn.error instanceof ApiError && [400, 401].includes(signIn.error.status)
                      ? 'Check your email and password.'
                      : 'Unable to sign in. Try again.',
                  )}
                </Alert>
              )}
              <Button type="submit" loading={signIn.isPending}>
                {t('Sign in')}
              </Button>
            </Stack>
          </form>
        </Stack>
      </Paper>
    </main>
  )
}

export function App() {
  const { t } = useTranslation()
  const session = useQuery({ queryKey: sessionKey, queryFn: api.workspaces })
  if (session.isPending) {
    return (
      <main className="sign-in">
        <LoadingState label={t('Checking session')} size="md" variant="inline" />
      </main>
    )
  }
  if (session.error) {
    return (
      <main className="sign-in">
        <Stack className="sign-in-panel">
          <Alert color="red" role="alert">
            {t('Unable to connect to MedFicha.')}
          </Alert>
          <Button onClick={() => session.refetch()}>{t('Retry')}</Button>
        </Stack>
      </main>
    )
  }
  if (!session.data) return <SignIn />
  return <WorkspaceShell session={session.data} />
}
