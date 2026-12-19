import type { ReactNode } from 'react'
import { ClubIcon, type ClubIconName } from './ClubIcon'

export function ClubHeading({ icon, children }: { icon?: ClubIconName; children: ReactNode }) {
  return <span className="club-page-heading">{icon && <span className="club-page-heading__icon"><ClubIcon name={icon} width={26} height={26} /></span>}<span>{children}</span></span>
}
