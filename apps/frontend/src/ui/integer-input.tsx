import { TextInput, type TextInputProps } from '@mantine/core'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { type Ref, useState } from 'react'
import { useTranslation } from 'react-i18next'

type IntegerInputProps = Omit<TextInputProps, 'type' | 'step' | 'min' | 'max' | 'onChange'> & {
  min: number
  max?: number
  onValueChange?: (value: string) => void
  ref?: Ref<HTMLInputElement>
}

export function IntegerInput({
  value,
  defaultValue,
  min,
  max = Number.MAX_SAFE_INTEGER,
  onValueChange,
  disabled,
  readOnly,
  ...props
}: IntegerInputProps) {
  const { t } = useTranslation()
  const [localValue, setLocalValue] = useState(String(defaultValue ?? ''))
  const current = String(value ?? localValue)
  const numeric = current === '' ? null : Number(current)

  function change(next: string) {
    if (value === undefined) setLocalValue(next)
    onValueChange?.(next)
  }

  function step(direction: -1 | 1) {
    const next = numeric === null ? Math.max(min, 0) : Math.trunc(numeric) + direction
    change(String(Math.min(max, Math.max(min, next))))
  }

  return (
    <TextInput
      {...props}
      className="integer-input"
      type="number"
      inputMode={min >= 0 ? 'numeric' : undefined}
      min={min}
      max={max}
      step={1}
      value={current}
      onChange={event => change(event.currentTarget.value)}
      disabled={disabled}
      readOnly={readOnly}
      rightSection={
        <div className="integer-input-steppers">
          <button
            type="button"
            tabIndex={-1}
            aria-label={t('Increase value')}
            disabled={disabled || readOnly || (numeric !== null && numeric >= max)}
            onMouseDown={event => event.preventDefault()}
            onClick={() => step(1)}
          >
            <ChevronUp size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label={t('Decrease value')}
            disabled={disabled || readOnly || (numeric !== null && numeric <= min)}
            onMouseDown={event => event.preventDefault()}
            onClick={() => step(-1)}
          >
            <ChevronDown size={14} aria-hidden="true" />
          </button>
        </div>
      }
    />
  )
}
