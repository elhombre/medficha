import '@mantine/dates/styles.css'
import { DateInput } from '@mantine/dates'
import { useUncontrolled } from '@mantine/hooks'
import dayjs from 'dayjs'
import 'dayjs/locale/ru'
import customParseFormat from 'dayjs/plugin/customParseFormat'
import { useTranslation } from 'react-i18next'
import { useDirty } from './editor'

dayjs.extend(customParseFormat)

export function DateField({
  label,
  name,
  value,
  defaultValue = null,
  onChange,
  disabled,
  readOnly,
  error,
  required,
}: {
  label: string
  name?: string
  value?: string | null
  defaultValue?: string | null
  onChange?: (date: string | null) => void
  disabled?: boolean
  readOnly?: boolean
  error?: string
  required?: boolean
}) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language === 'ru' ? 'ru' : 'en'
  const [selected, setSelected] = useUncontrolled({
    value,
    defaultValue,
    finalValue: null,
    onChange,
  })
  useDirty(value === undefined && (selected || null) !== (defaultValue || null))

  const numericDate = new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'UTC',
  })
  const fullDate = new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeZone: 'UTC' })

  return (
    <DateInput
      label={label}
      name={name}
      value={selected || null}
      onChange={setSelected}
      disabled={disabled}
      readOnly={readOnly}
      error={error}
      required={required}
      placeholder={t('Date placeholder')}
      clearable={!readOnly}
      clearButtonProps={{ 'aria-label': t('Clear date') }}
      locale={locale}
      firstDayOfWeek={locale === 'ru' ? 1 : 0}
      valueFormat={date => numericDate.format(new Date(date))}
      dateParser={input => {
        const formats = locale === 'ru' ? ['DD.MM.YYYY', 'D.M.YYYY'] : ['MM/DD/YYYY', 'M/D/YYYY']
        const date = dayjs(input.trim(), ['YYYY-MM-DD', ...formats], true)
        return date.isValid() ? date.format('YYYY-MM-DD') : null
      }}
      popoverProps={{ zIndex: 350, floatingStrategy: 'fixed', hideDetached: false }}
      getDayProps={date => ({ 'aria-label': fullDate.format(new Date(date)) })}
      ariaLabels={{
        monthLevelControl: t('Choose a month'),
        yearLevelControl: t('Choose a year'),
        previousMonth: t('Previous month'),
        nextMonth: t('Next month'),
        previousYear: t('Previous year'),
        nextYear: t('Next year'),
        previousDecade: t('Previous decade'),
        nextDecade: t('Next decade'),
      }}
    />
  )
}
