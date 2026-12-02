import { Loader, type MantineSize } from '@mantine/core'

export function LoadingState({
  label,
  variant = 'section',
  size = 'sm',
}: {
  label: string
  variant?: 'page' | 'section' | 'inline'
  size?: MantineSize
}) {
  return (
    <div className="loading-state" data-variant={variant}>
      <Loader size={size} aria-label={label} />
    </div>
  )
}
