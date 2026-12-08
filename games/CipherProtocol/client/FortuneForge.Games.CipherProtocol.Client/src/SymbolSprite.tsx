import { SYMBOLS, type SymbolId } from './contracts.js'
import symbolAtlas from './assets/symbols.png?no-inline'
import maskedWild from './assets/symbols/wild-masked-v2.png?no-inline'

/** One artwork owner shared by settled symbols, moving reels and motion ghosts. */
export function SymbolSprite({ symbol, className = '' }: { symbol: SymbolId; className?: string }) {
  const index = SYMBOLS.indexOf(symbol)
  const artwork = symbol === 'WILD'
    ? { backgroundImage: `url("${maskedWild}")`, backgroundSize: '100% 100%', backgroundPosition: 'center' }
    : { backgroundImage: `url("${symbolAtlas}")`, backgroundPosition: `${index % 4 / 3 * 100}% ${Math.floor(index / 4) / 3 * 100}%` }
  return <span className={`cp-symbol cp-symbol--${symbol.toLowerCase()} ${className}`} aria-hidden="true"
    style={artwork} />
}
