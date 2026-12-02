import { ActionIcon, Popover, Text } from '@mantine/core'
import { Info } from 'lucide-react'
import { createContext, type ReactNode, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useFieldHelpText } from './preferences'

export const FieldHelpActivity = createContext<((change: 1 | -1) => void) | null>(null)

export function FieldHelp({ label, children }: { label: string; children: ReactNode }) {
  const { t } = useTranslation()
  const [text] = useFieldHelpText()
  const register = useContext(FieldHelpActivity)
  const [shown, setShown] = useState(false)
  const [pinned, setPinned] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const opened = !text && (shown || pinned)

  function show() {
    clearTimeout(timer.current)
    setShown(true)
  }

  function hideSoon() {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setShown(false), 150)
  }

  function dismiss() {
    setShown(false)
    setPinned(false)
  }

  useEffect(() => () => clearTimeout(timer.current), [])
  useLayoutEffect(() => {
    if (!opened || !register) return
    register(1)
    return () => register(-1)
  }, [opened, register])
  useEffect(() => {
    if (!opened) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        dismiss()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [opened])

  if (text)
    return (
      <Text component="span" size="xs" c="dimmed">
        {children}
      </Text>
    )
  return (
    <Popover opened={opened} onDismiss={dismiss} withArrow withinPortal zIndex={400} width={280}>
      <Popover.Target>
        <ActionIcon
          type="button"
          aria-label={t('Help with {{field}}', { field: label })}
          variant="subtle"
          color="gray"
          size={28}
          onPointerEnter={event => {
            if (event.pointerType === 'mouse') show()
          }}
          onPointerLeave={event => {
            if (event.pointerType === 'mouse') hideSoon()
          }}
          onFocus={event => {
            if (event.currentTarget.matches(':focus-visible')) show()
          }}
          onBlur={hideSoon}
          onClick={event => {
            event.preventDefault()
            event.stopPropagation()
            if (pinned) dismiss()
            else setPinned(true)
          }}
        >
          <Info size={17} aria-hidden="true" />
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown onMouseEnter={show} onMouseLeave={hideSoon} maw="calc(100vw - 24px)">
        <Text size="sm">{children}</Text>
      </Popover.Dropdown>
    </Popover>
  )
}
