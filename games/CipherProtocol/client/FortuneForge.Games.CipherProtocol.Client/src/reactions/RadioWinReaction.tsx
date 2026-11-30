import { useEffect, useState, type CSSProperties } from 'react'
import type { RadioWinReaction as RadioReaction } from './radioReaction.js'
import './RadioWinReaction.css'

/** Comic transmission anchored beside the operative's radio; never a wager control. */
export function RadioWinReaction({ reaction, onComplete }: { reaction: RadioReaction | null; onComplete?: () => void }) {
  const [finished, setFinished] = useState<string | null>(null)
  const key = reaction ? `${reaction.spinId}:${reaction.tier}` : null
  useEffect(() => {
    if (!reaction || !key) return
    const timer = setTimeout(() => { setFinished(key); onComplete?.() }, reaction.durationMs)
    return () => clearTimeout(timer)
  }, [key, reaction?.durationMs, onComplete])
  if (!reaction || key === finished) return null
  return <div key={key} className="cp-radio-reaction" data-tier={reaction.tier} role="status" aria-live="polite"
    style={{ '--radio-reaction-ms': `${reaction.durationMs}ms` } as CSSProperties}>
    <div className="cp-radio-reaction__bubble">
      <span className="cp-radio-reaction__channel" aria-hidden="true"><i /> FIELD COMMS</span>
      <strong>{reaction.text}</strong>
      <span className="cp-radio-reaction__bars" aria-hidden="true">▂▄▆▃▅</span>
    </div>
  </div>
}
