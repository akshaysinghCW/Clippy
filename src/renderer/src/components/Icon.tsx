// Icons (Round 1 of the UI/UX work): one look everywhere, modelled on Apple's
// SF Symbols. Thin, even lines in the current text colour, 16 px by default,
// never filled and never coloured on their own. Use it as
// <Icon icon={Settings} /> with any icon from lucide-react.

import type { LucideIcon, LucideProps } from 'lucide-react'

export interface IconProps extends Omit<LucideProps, 'ref'> {
  icon: LucideIcon
  /** Read out by screen readers. Leave it out when a text label sits next to the icon. */
  label?: string
}

export function Icon({ icon: Glyph, size = 16, label, className, ...rest }: IconProps): React.JSX.Element {
  return (
    <Glyph
      size={size}
      strokeWidth={1.6}
      absoluteStrokeWidth
      className={className ? `icon ${className}` : 'icon'}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? 'img' : undefined}
      focusable="false"
      {...rest}
    />
  )
}
