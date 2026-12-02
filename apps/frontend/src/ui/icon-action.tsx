import { ActionIcon, type ActionIconProps, Indicator, Tooltip, type TooltipProps } from '@mantine/core'
import type { ReactNode } from 'react'

export const iconStroke = 1.75

export function IconAction({
  label,
  children,
  onClick,
  variant = 'subtle',
  color,
  size = 34,
  radius = 'md',
  disabled,
  active,
  expanded,
  className,
  tooltipPosition = 'bottom',
  zIndex = 500,
  indicator,
  indicatorLabel,
  indicatorSize = 8,
}: {
  label: string
  children: ReactNode
  onClick: () => void
  variant?: ActionIconProps['variant']
  color?: ActionIconProps['color']
  size?: ActionIconProps['size']
  radius?: ActionIconProps['radius']
  disabled?: boolean
  active?: boolean
  expanded?: boolean
  className?: string
  tooltipPosition?: TooltipProps['position']
  zIndex?: number
  indicator?: boolean
  indicatorLabel?: ReactNode
  indicatorSize?: number
}) {
  const button = (
    <ActionIcon
      type="button"
      size={size}
      radius={radius}
      variant={variant}
      color={color}
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      aria-expanded={expanded}
      disabled={disabled}
      onClick={onClick}
      className={className}
    >
      {children}
    </ActionIcon>
  )

  const target = indicator ? (
    <Indicator
      inline
      size={indicatorLabel !== undefined ? 18 : indicatorSize}
      label={indicatorLabel}
      offset={indicatorLabel !== undefined ? 4 : 6}
      color="medical"
      styles={
        indicatorLabel !== undefined
          ? { indicator: { fontSize: '0.6875rem', fontWeight: 650, paddingInline: '0.25rem' } }
          : undefined
      }
    >
      {button}
    </Indicator>
  ) : (
    button
  )

  return (
    <Tooltip
      label={label}
      position={tooltipPosition}
      openDelay={300}
      events={{ hover: true, focus: true, touch: false }}
      zIndex={zIndex}
    >
      {target}
    </Tooltip>
  )
}
