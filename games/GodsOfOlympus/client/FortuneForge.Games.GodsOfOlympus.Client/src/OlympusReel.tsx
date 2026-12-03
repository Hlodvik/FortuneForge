import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { SlotSymbol } from '@fortuneforge/slot-client-core'
import { GODS_OF_OLYMPUS_SYMBOLS as symbols } from './symbols'
import { OLYMPUS_REEL_MOTION } from './olympusReelMotion'

type OlympusReelProps = {
  column: readonly string[]
  index: number
  phase: string
  cleared: ReadonlySet<string>
  drops: readonly number[]
  step: number
  instant: boolean
  onLand: () => void
}

/** One continuous strip: the server result enters above two cosmetic copies of the previous board. */
export function OlympusReel({ column, index, phase, cleared, drops, step, instant, onLand }: OlympusReelProps) {
  const strip = useRef<HTMLDivElement>(null)
  const motion = useRef<Animation | null>(null)
  const landed = useRef(onLand)
  const [outgoing, setOutgoing] = useState(column)
  const [settled, setSettled] = useState(false)
  useLayoutEffect(() => { landed.current = onLand }, [onLand])
  useLayoutEffect(() => {
    const element = strip.current
    if (!element) return
    // Read the live position before cancelling the rolling animation. Cancelling first snaps it back.
    const position = getComputedStyle(element).transform
    motion.current?.cancel()
    motion.current = null
    if (instant || typeof element.animate !== 'function' || phase !== 'spin' && phase !== 'land') {
      element.style.transform = 'translateY(0)'
      if (instant) setSettled(false)
      return
    }
    if (phase === 'spin') {
      setSettled(false)
      setOutgoing(column)
      element.style.transform = 'translateY(-66.6666667%)'
      motion.current = element.animate([
        { transform: 'translateY(-66.6666667%)' },
        { transform: 'translateY(-33.3333333%)' },
      ], { duration: OLYMPUS_REEL_MOTION.loopMs, iterations: Infinity, easing: 'linear' })
    } else {
      // The incoming result is still above the window at this position; previous symbols keep moving out.
      const from = position === 'none' ? 'translateY(-66.6666667%)' : position
      element.style.transform = from
      const landing = element.animate([
        { transform: from, filter: 'blur(var(--olympus-reel-blur))' },
        { transform: 'translateY(0)', filter: 'blur(0px)' },
      ], {
        duration: OLYMPUS_REEL_MOTION.landingMs + index * OLYMPUS_REEL_MOTION.columnStaggerMs,
        easing: 'cubic-bezier(.25,.25,.35,1)', fill: 'forwards',
      })
      landing.onfinish = () => {
        if (motion.current !== landing) return
        element.style.transform = 'translateY(0)'
        setSettled(true)
        landed.current()
      }
      motion.current = landing
    }
  }, [phase, instant, column, index])
  useLayoutEffect(() => () => { motion.current?.cancel(); motion.current = null }, [])
  const rolling = phase === 'spin'
  const previous = column.map((_, row) => outgoing[row % outgoing.length])
  const cells = [...column, ...previous, ...previous]
  return <div className="olympus-reel">
    <div ref={strip} className={`olympus-reel__strip ${rolling ? 'is-rolling' : phase === 'land' ? 'is-landing' : ''}`}
      style={{ '--strip-rows': cells.length } as CSSProperties}>
      {cells.map((symbol, row) => {
        const visibleResult = row < column.length
        const selected = visibleResult && !rolling && cleared.has(`${index}:${row}`)
        const winning = selected && (phase === 'win' || phase === 'clear')
        return <div key={`${step}:${row}:${drops[row] ?? 0}`}
          aria-hidden={!visibleResult || undefined}
          className={`gods-tumble__cell ${selected && phase === 'power' ? 'gods-tumble__cell--power' : ''} ${settled && visibleResult && !instant ? 'olympus-symbol--landed' : ''} ${winning ? phase === 'clear' ? 'gods-tumble__cell--clear' : 'gods-tumble__cell--award' : visibleResult && !rolling && drops[row] ? 'gods-tumble__cell--drop' : ''}`}
          style={{ '--gods-tumble-rows': drops[row] ?? 0 } as CSSProperties}>
          <SlotSymbol symbol={symbol} symbolSet={symbols} reelIndex={index} rowIndex={row % column.length} animated={false} highlighted={winning} />
        </div>
      })}
    </div>
  </div>
}
