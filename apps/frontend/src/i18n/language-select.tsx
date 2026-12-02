import { NativeSelect } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { chooseLanguage, type Language } from './index'

export function LanguageSelect() {
  const { t, i18n } = useTranslation()
  return (
    <NativeSelect
      label={t('Language')}
      data={[
        { value: 'ru', label: i18n.getFixedT('ru')('Language name') },
        { value: 'en', label: i18n.getFixedT('en')('Language name') },
      ]}
      value={i18n.language}
      onChange={event => void chooseLanguage(event.currentTarget.value as Language)}
    />
  )
}
