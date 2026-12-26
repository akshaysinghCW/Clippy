import { X } from 'lucide-react'
import { Icon } from './Icon'

/** The round close button at the top right of every window (Round 5). Esc closes them too. */
export function CloseButton({ onClick }: { onClick: () => void }): React.JSX.Element {
  return (
    <button className="close-button" onClick={onClick} aria-label="Close" title="Close (Esc)">
      <Icon icon={X} size={14} strokeWidth={2} />
    </button>
  )
}
