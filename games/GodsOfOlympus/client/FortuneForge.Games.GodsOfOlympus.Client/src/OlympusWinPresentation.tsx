import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { usePrefersReducedMotion, type GridPosition } from '@fortuneforge/slot-client-core'
import { GODS_OF_OLYMPUS_SYMBOLS as symbols } from './symbols'
import { OlympusCongratulations } from './OlympusCongratulations'
import niceArt from './assets/art/reference/nice.png'
import sensationalArt from './assets/art/reference/sensational.png'
import superbArt from './assets/art/reference/superb.png'
import megaArt from './assets/art/reference/mega.png'
import './olympusWinPresentation.css'

const currency = new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR' })
export const formatOlympusCents = (cents: number) => currency.format(cents / 100)
export const OLYMPUS_WIN_TIMING = { hold: 1250, clear: 240, refill: 440, groupCount: 750, totalCount: 1000 } as const

/** Presentation only: every target is an already validated, settled server award. */
export function OlympusCountUp({ value, startAt = 0, duration = 650, instant = false, format = String, onComplete, onValueChange, className = '' }: {
  value: number; duration?: number; instant?: boolean; format?: (value: number) => string
  startAt?: number; onComplete?: () => void; onValueChange?: (value: number) => void; className?: string
}) {
  const reduced = usePrefersReducedMotion()
  const [shown, setShown] = useState(reduced || instant ? value : startAt)
  const current = useRef(shown)
  const complete = useRef(onComplete)
  const publishValue = useRef(onValueChange)
  useEffect(() => { complete.current = onComplete }, [onComplete])
  useEffect(() => { publishValue.current = onValueChange }, [onValueChange])
  useEffect(() => {
    let frame = 0
    const from = current.current
    const publish = (amount: number) => { current.current = amount; setShown(amount); publishValue.current?.(amount) }
    if (reduced || instant || duration <= 0 || from === value) {
      publish(value); complete.current?.(); return
    }
    const start = performance.now()
    const tick = (time: number) => {
      const progress = Math.min(1, Math.max(0, (time - start) / duration))
      publish(Math.round(from + (value - from) * (1 - (1 - progress) ** 3)))
      if (progress < 1) frame = requestAnimationFrame(tick)
      else complete.current?.()
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [value, duration, instant, reduced])
  const displayed = reduced || instant ? value : shown
  return <span className={`olympus-count-up ${className}`} data-counting={displayed !== value || undefined} aria-label={format(value)}>
    <span aria-hidden="true">{format(displayed)}</span>
    <span className="olympus-game__accessible">{format(value)}</span>
  </span>
}

export type OlympusCelebration = {
  title: string; text: string; detail?: string; points?: number; wagerPoints?: number; spins?: number; tier?: 'big' | 'mega' | 'legendary' | 'ultimate'
}

const REFERENCE_WIN_TITLES = {
  big: { title: 'NICE!', art: niceArt }, mega: { title: 'SENSATIONAL!', art: sensationalArt },
  legendary: { title: 'SUPERB!', art: superbArt }, ultimate: { title: 'MEGA!', art: megaArt },
} as const

/** Cosmetic tiers only. Awards and wager amounts are already settled by the server. */
const olympusWinTier = (points: number, wagerPoints: number) =>
  points >= wagerPoints * 100 ? 'ultimate' : points >= wagerPoints * 50 ? 'legendary' : points >= wagerPoints * 25 ? 'mega' : 'big'
export function olympusWinCelebration(points: number, wagerPoints: number): OlympusCelebration {
  const tier = olympusWinTier(points, wagerPoints)
  return { title: REFERENCE_WIN_TITLES[tier].title, tier, text: '', points, wagerPoints }
}

type CelebrationProps = {
  celebration: OlympusCelebration | null
  onClose: () => void
  onCountingChange?: (counting: boolean) => void
  onTierChange?: (tier: NonNullable<OlympusCelebration['tier']>) => void
}

export function OlympusCelebrationDialog({ celebration, onClose, onCountingChange, onTierChange }: CelebrationProps) {
  if (!celebration) return null
  return <Celebration key={`${celebration.title}:${celebration.points}:${celebration.spins}`} celebration={celebration} onClose={onClose} onCountingChange={onCountingChange} onTierChange={onTierChange} />
}

function Celebration({ celebration, onClose, onCountingChange, onTierChange }: CelebrationProps & { celebration: OlympusCelebration }) {
  const reduced = usePrefersReducedMotion()
  const close = useRef<HTMLButtonElement>(null)
  const hasCounter = celebration.points !== undefined || celebration.spins !== undefined
  const [instant, setInstant] = useState(false)
  const [counting, setCounting] = useState(hasCounter && !reduced)
  const [liveCents, setLiveCents] = useState(reduced ? (celebration.points ?? 0) * 25 : 0)
  const pointerIntent = useRef<'skip' | 'close' | null>(null)
  const duration = celebration.tier === 'ultimate' ? 5200 : celebration.tier === 'legendary' ? 4200 : celebration.tier === 'mega' ? 3200 : celebration.points !== undefined ? 2300 : 850
  const liveTier = celebration.tier && counting && celebration.wagerPoints
    ? olympusWinTier(liveCents / 25, celebration.wagerPoints) : celebration.tier
  const heading = liveTier ? REFERENCE_WIN_TITLES[liveTier] : null
  useEffect(() => { if (liveTier) onTierChange?.(liveTier) }, [liveTier, onTierChange])
  useEffect(() => {
    if (!counting || celebration.points === undefined) return
    onCountingChange?.(true)
    return () => onCountingChange?.(false)
  }, [counting, celebration.points, onCountingChange])
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    close.current?.focus({ preventScroll: true })
    return () => previous?.focus({ preventScroll: true })
  }, [])
  const reveal = (intent: 'skip' | 'close' = counting ? 'skip' : 'close') => {
    if (intent === 'skip') { setInstant(true); setCounting(false) } else onClose()
  }
  return <div className={`olympus-celebration olympus-celebration--${celebration.tier ?? 'bonus'} ${counting ? 'is-counting' : 'is-complete'}`}
    role="dialog" aria-modal="true" aria-labelledby="olympus-celebration-title"
    onClick={event => { if (!(event.target as Element).closest('button')) reveal() }}
    onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); onClose() }
      else if (event.key === 'Tab') { event.preventDefault(); close.current?.focus() }
    }}>
    <div className="olympus-celebration__content">
      <div className="olympus-celebration__frame" aria-hidden="true" />
      <div className="olympus-celebration__layout">
      <h2 key={liveTier ?? 'bonus'} data-tier={liveTier} id="olympus-celebration-title">
        <span className="olympus-game__accessible">{heading?.title ?? celebration.title}</span>
        {heading ? <img className="olympus-celebration__heading-art" src={heading.art} alt="" /> : <OlympusCongratulations />}
      </h2>
      {!heading && <p className="olympus-celebration__message">{celebration.text}</p>}
      {hasCounter && <div className="olympus-celebration__counter">
        <OlympusCountUp value={celebration.points !== undefined ? celebration.points * 25 : celebration.spins!}
          duration={duration} instant={instant} format={celebration.points !== undefined ? formatOlympusCents : String}
          onComplete={() => setCounting(false)} onValueChange={setLiveCents} />
        {celebration.spins !== undefined && <small>FREE SPINS</small>}
      </div>}
      {celebration.detail && <p className="olympus-celebration__detail">{celebration.detail}</p>}
      <button type="button" ref={close} aria-label={counting ? 'Skip count-up' : 'Continue'}
        onPointerDown={() => { pointerIntent.current = counting ? 'skip' : 'close' }}
        onPointerCancel={() => { pointerIntent.current = null }}
        onKeyDown={() => { pointerIntent.current = null }}
        onClick={() => { const intent = pointerIntent.current; pointerIntent.current = null; reveal(intent ?? undefined) }}>
        <span className="olympus-game__accessible">{counting ? 'Skip count-up' : 'Continue'}</span>
        <span aria-hidden="true">{counting ? 'PRESS ANYWHERE TO SKIP' : 'PRESS ANYWHERE TO CONTINUE'}</span></button>
      </div>
    </div>
  </div>
}

export type OlympusCollectedCoin = GridPosition & { value: number }
export function OlympusMultiplierCollection({ coins, columns, rows, multiplier, from, prizePoints, instant }: {
  coins: readonly OlympusCollectedCoin[]; columns: number; rows: number; multiplier: number; from: number; prizePoints: number; instant: boolean
}) {
  return <div className="olympus-multiplier-collection" aria-label={`Collected multiplier ${multiplier} times`}>
    <div aria-hidden="true" className="olympus-multiplier-collection__flights">{coins.map((coin, index) => <span key={`${coin.reel}:${coin.row}`}
      style={{ '--coin-left': `${(coin.reel + .5) / columns * 100}%`, '--coin-top': `${(coin.row + .5) / rows * 100}%`, '--flight-delay': `${Math.min(index * 70, 350)}ms` } as CSSProperties}>
      <img src={symbols.definitions.X2?.image} alt="" /><b>+{coin.value}×</b>
    </span>)}</div>
    <div className="olympus-multiplier-collection__total"><small>DIVINE MULTIPLIER</small>
      <strong><OlympusCountUp key={`${from}:${multiplier}`} value={multiplier} startAt={from} duration={750} instant={instant} />×</strong>
      <p>{formatOlympusCents(prizePoints * 25)} × {multiplier}</p>
    </div>
  </div>
}
