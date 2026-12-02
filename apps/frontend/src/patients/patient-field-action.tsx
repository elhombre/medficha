import { Link2, Plus } from 'lucide-react'
import { IconAction, iconStroke } from '../ui/icon-action'

export function PatientFieldAction({
  icon,
  label,
  onClick,
  disabled,
}: {
  icon: 'add' | 'link'
  label: string
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <IconAction label={label} variant="light" size={36} zIndex={360} disabled={disabled} onClick={onClick}>
      {icon === 'add' ? (
        <Plus size={18} strokeWidth={iconStroke} aria-hidden="true" />
      ) : (
        <Link2 size={18} strokeWidth={iconStroke} aria-hidden="true" />
      )}
    </IconAction>
  )
}
