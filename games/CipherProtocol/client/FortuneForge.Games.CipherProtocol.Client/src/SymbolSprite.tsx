import { SYMBOLS, type SymbolId } from './contracts.js'
import symbolAtlas from './assets/symbols.png?no-inline'

/** The original symbol atlas has one row-major owner shared by reels and motion ghosts. */
export function SymbolSprite({ symbol, className = '' }: { symbol: SymbolId; className?: string }) {
  const index = SYMBOLS.indexOf(symbol)
  return <span className={`cp-symbol cp-symbol--${symbol.toLowerCase()} ${className}`} aria-hidden="true"
    style={{ backgroundImage: `url("${symbolAtlas}")`, backgroundPosition: `${index % 4 / 3 * 100}% ${Math.floor(index / 4) / 3 * 100}%` }} />
}
