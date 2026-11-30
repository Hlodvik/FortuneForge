import type { CSSProperties } from 'react'
import type { SymbolId } from './contracts.js'
import { SymbolSprite } from './SymbolSprite.js'
import './CabinetSymbol.css'

/** Repeated glyphs are the server's ways multiplier within one logical cell. */
export function CabinetSymbol({ symbol, ways = 1, intelAmount = 1 }: { symbol: SymbolId; ways?: number; intelAmount?: number }) {
  if (symbol === 'INTEL' && intelAmount === 0) return null
  const copies = ways === 3 ? [[-25, -14], [25, -14], [0, 14]] : [[-18.5, -16], [18.5, 16]]
  return <>
    <span className="cp-symbol-art" aria-hidden="true">
      {symbol === 'INTEL' ? <>{Array.from({ length: Math.max(0, intelAmount - 1) }, (_, index) => <span className="cp-intel-stack-copy" key={index} style={{ transform: `translate(${-5 * (index + 1)}%,${-5 * (index + 1)}%)` }}><SymbolSprite symbol="INTEL" /></span>)}<SymbolSprite symbol="INTEL" /></>
        : ways > 1 ? <span className="cp-way-stack">{copies.map(([x, y], index) => <span className="cp-way-copy" key={`${ways}:${index}`} style={{ '--cp-copy-x': `${x / 140 * 100}%`, '--cp-copy-y': `${y / 140 * 100}%` } as CSSProperties}><SymbolSprite symbol={symbol} /></span>)}</span>
          : <SymbolSprite symbol={symbol} />}
    </span>
    {ways > 1 && <span className="cp-ways" aria-hidden="true">×{ways}</span>}
  </>
}
