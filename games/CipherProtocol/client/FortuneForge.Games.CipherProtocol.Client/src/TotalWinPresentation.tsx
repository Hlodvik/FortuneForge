import { useEffect, useId, useRef, useState } from 'react'
import { formatMoneyCents as money } from './formatMoney.js'
import { usePresentationClock } from './usePresentationClock.js'
import { sampleTotalWinCounter, TOTAL_WIN_TIMING } from './winPresentation.js'
import './WinPresentation.css'

export function TotalWinPresentation({ amountCents, reducedMotion, onContinue, onCountComplete }: {
  amountCents: number
  reducedMotion: boolean
  onContinue: () => void
  onCountComplete?: () => void
}) {
  const [skipped, setSkipped] = useState(false)
  const [exiting, setExiting] = useState(false)
  const reported = useRef(false)
  const id = useId()
  const elapsed = usePresentationClock(amountCents, TOTAL_WIN_TIMING.leadMs + TOTAL_WIN_TIMING.countMs, skipped || reducedMotion || amountCents <= 0)
  const sample = sampleTotalWinCounter(amountCents, elapsed, skipped || reducedMotion || amountCents <= 0)
  useEffect(() => { if (sample.complete && !reported.current) { reported.current = true; onCountComplete?.() } }, [sample.complete, onCountComplete])
  useEffect(() => {
    if (!exiting) return
    const timeout = setTimeout(onContinue, reducedMotion ? 0 : TOTAL_WIN_TIMING.fadeMs)
    return () => clearTimeout(timeout)
  }, [exiting, onContinue, reducedMotion])
  return <div className={`cp-modal-scrim cp-total-win-scrim${exiting ? ' cp-total-win-scrim--exiting' : ''}`}>
    <section className="cp-modal cp-total-win" role="dialog" aria-modal="true" aria-labelledby={id}>
      <p className="cp-eyebrow">Operation complete</p><h2 id={id}>TOTAL WIN</h2>
      <strong className="cp-total-win-amount" aria-label={`Total win ${money(amountCents)}`} aria-live="off">{money(sample.amountCents)}</strong>
      <p>All awards secured</p>
      <button type="button" autoFocus disabled={exiting} onClick={() => sample.complete ? setExiting(true) : setSkipped(true)}>{sample.complete ? 'Continue' : 'Finish count'}</button>
    </section>
  </div>
}
