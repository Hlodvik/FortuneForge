import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { CabinetSymbol } from '../CabinetSymbol.js'
import { sampleReelMotion, startReelPlayback, type ReelMotion } from './reelMotion.js'
import './ReelStrip.css'

/** This hidden-to-accessibility strip is artwork in transit, never a game board. */
export function ReelStrip({ motion, reel, reducedMotion }: { motion: ReelMotion; reel: number; reducedMotion: boolean }) {
  const current = useRef({ motion, reducedMotion }); current.current = { motion, reducedMotion }
  const [sample, setSample] = useState(() => sampleReelMotion(motion, reel, Math.max(0, performance.now() - motion.startedAtMs), reducedMotion))
  useLayoutEffect(() => startReelPlayback(motion.startedAtMs, elapsed => {
    const value = sampleReelMotion(current.current.motion, reel, elapsed, current.current.reducedMotion)
    setSample(value)
    return value.visible
  }, { now: () => performance.now(), request: callback => requestAnimationFrame(callback), cancel: id => cancelAnimationFrame(id) }), [motion.serial, !!motion.target, motion.hurried, reel, reducedMotion])
  if (!sample.visible) return null
  return <div className="cp-reel-motion" aria-hidden="true" data-landed={sample.landed}>
    {sample.rows.map(row => <div className="cp-reel-motion-row" key={row.slot} data-target={row.isTarget}
      style={{ transform: `translateY(${(row.slot + sample.fraction) * 100}%)` } as CSSProperties}>
      <div className="cp-reel-motion-glyph" style={{ transform: `scale(${row.scaleX},${row.scaleY})` }}><CabinetSymbol symbol={row.symbol} ways={row.ways} intelAmount={row.intelAmount} /></div>
    </div>)}
  </div>
}
