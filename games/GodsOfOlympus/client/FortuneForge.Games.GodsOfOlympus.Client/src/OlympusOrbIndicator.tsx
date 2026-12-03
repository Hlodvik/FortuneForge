import type { CSSProperties, ReactNode } from 'react'
import multiplierOrb from './assets/art/reference/multiplier-marker.png'
import chargedOrb from './assets/art/reference/sparks-marker.png'

/** Uses the captured multiplier-orb artwork, with its value integrated into the gem. */
export function OlympusOrbIndicator({ label, children, charged = false, charge = 1 }: {
  label: string; children: ReactNode; charged?: boolean; charge?: number
}) {
  return <span className="olympus-orb-indicator" style={{ '--orb-charge': Math.max(0, Math.min(1, charge)),
    '--orb-center-x': charged ? '48.29%' : '46.34%', '--orb-center-y': charged ? '50.2%' : '44.47%' } as CSSProperties}>
    <span className="olympus-orb-indicator__label">{label}</span>
    <span className="olympus-orb-indicator__gem">
      <img src={charged ? chargedOrb : multiplierOrb} alt="" aria-hidden="true" />
      <span className="olympus-orb-indicator__value">{children}</span>
    </span>
  </span>
}
