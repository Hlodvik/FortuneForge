import { useEffect, useState, type CSSProperties } from 'react'
import { usePrefersReducedMotion, type GridPosition } from '@fortuneforge/slot-client-core'
import { OlympusCountUp, formatOlympusCents, OLYMPUS_WIN_TIMING } from './OlympusWinPresentation'

type GodsTumbleAwardBadgeProps = {
  positions: readonly GridPosition[]
  columns: number
  rows: number
  amount: string
  amountPoints?: number
  total?: boolean
  instant?: boolean
  onCountingChange?: (counting: boolean) => void
}

export function GodsTumbleAwardBadge({ positions, columns, rows, amount, amountPoints, total = false, instant = false, onCountingChange }: GodsTumbleAwardBadgeProps) {
  const reduced = usePrefersReducedMotion()
  const [counting, setCounting] = useState(Boolean(amountPoints) && !instant && !reduced)
  useEffect(() => {
    if (!counting || instant || reduced) return
    onCountingChange?.(true)
    return () => onCountingChange?.(false)
  }, [counting, instant, reduced, onCountingChange])
  const centerX = positions.length ? positions.reduce((sum, { reel }) => sum + reel + 0.5, 0) / positions.length : columns / 2
  const centerY = positions.length ? positions.reduce((sum, { row }) => sum + row + 0.5, 0) / positions.length : rows / 2

  return (
    <strong
      className="gods-tumble__award"
      data-award-kind={total ? 'total' : 'tumble'}
      style={{
        '--gods-tumble-award-x': `${centerX / columns * 100}%`,
        '--gods-tumble-award-y': `${centerY / rows * 100}%`,
        '--olympus-win-hold': `${OLYMPUS_WIN_TIMING.hold}ms`,
      } as CSSProperties}
      aria-hidden="true"
    >
      <small>{total ? 'TOTAL WIN' : 'TUMBLE WIN'}</small>
      {amountPoints === undefined ? amount : <OlympusCountUp value={amountPoints * 25} duration={total ? OLYMPUS_WIN_TIMING.totalCount : OLYMPUS_WIN_TIMING.groupCount}
        instant={instant || reduced} format={formatOlympusCents} onComplete={() => setCounting(false)} />}
    </strong>
  )
}
