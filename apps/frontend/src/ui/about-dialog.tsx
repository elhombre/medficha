import { Group, Modal, Stack, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { BrandIcon } from './brand-icon'

declare const __APP_VERSION__: string

export function AboutDialog({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const { t } = useTranslation()

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t('About')}
      centered
      size="sm"
      zIndex={300}
      closeButtonProps={{ 'aria-label': t('Close') }}
    >
      <Stack gap="md">
        <Group gap="md" wrap="nowrap">
          <BrandIcon />
          <div>
            <Text size="xl" fw={700}>
              {t('MedFicha')}
            </Text>
            <Text size="sm" c="dimmed">
              {t('Version {{version}}', { version: __APP_VERSION__ })}
            </Text>
          </div>
        </Group>
        <Text>{t('About description')}</Text>
      </Stack>
    </Modal>
  )
}
