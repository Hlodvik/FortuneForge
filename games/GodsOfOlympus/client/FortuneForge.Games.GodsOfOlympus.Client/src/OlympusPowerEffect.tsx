import type { CSSProperties } from 'react'
import type { GridPosition } from '@fortuneforge/slot-client-core'
import { OLYMPUS_PATRONS, type OlympusGod } from './divine'
import { OLYMPUS_PATRON_ART } from './olympusPatronArt'
import './olympusPowerEffect.css'

const titles: Record<OlympusGod, string> = { zeus: 'THUNDERSTRIKE', poseidon: 'TIDAL SURGE', hades: 'UNDERWORLD' }
export const OLYMPUS_POWER_TIMING = { charge: 1100, reveal: 950 } as const

/** Displays only the positions and replacement symbols already chosen by the paid server. */
export function OlympusPowerEffect({ god, positions, columns, rows, instant }: {
  god: OlympusGod; positions: readonly GridPosition[]; columns: number; rows: number; instant: boolean
}) {
  return <div className="olympus-power" data-god={god} data-instant={instant || undefined} aria-hidden="true">
    <div className="olympus-power__veil" />
    <div className="olympus-power__element" />
    <img className="olympus-power__portrait" src={OLYMPUS_PATRON_ART[god]} alt="" />
    <div className="olympus-power__title"><strong>{OLYMPUS_PATRONS.find(patron => patron.id === god)!.name}</strong><small>{titles[god]}</small></div>
    <svg className="olympus-power__trails" viewBox="0 0 100 100" preserveAspectRatio="none">
      {positions.map(({ reel, row }, index) => {
        const x = (reel + .5) / columns * 100, y = (row + .5) / rows * 100
        return <path key={`${reel}:${row}`} pathLength="1" style={{ '--power-delay': `${index * 24}ms` } as CSSProperties}
          d={god === 'zeus' ? `M ${x - 7} 0 L ${x + 3} ${y * .35} L ${x - 2} ${y * .55} L ${x} ${y}`
            : `M 18 70 Q ${45 + index * 3} ${god === 'hades' ? 110 : -20} ${x} ${y}`} />
      })}
    </svg>
    {positions.map(({ reel, row }, index) => {
      const x = (reel + .5) / columns * 100, y = (row + .5) / rows * 100
      return <div key={`${reel}:${row}`} className="olympus-power__target" data-reel={reel} data-row={row}
        style={{ left: `${x}%`, top: `${y}%`, width: `${170 / columns}%`, height: `${170 / rows}%`, '--power-delay': `${index * 24}ms` } as CSSProperties}>
        <i className="olympus-power__plume" /><i className="olympus-power__sparks" />
      </div>
    })}
  </div>
}
