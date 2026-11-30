import { useEffect, useRef, type CSSProperties } from 'react'
import { formatMoneyCents as money } from './formatMoney.js'
import { cabinetPoint } from './effects/cabinetGeometry.js'
import { sampleWinCounter, WAY_LABEL_MS, winPresentationDuration, winTierTitle, type CabinetWinPlan } from './winPresentation.js'
import { usePresentationClock } from './usePresentationClock.js'
import './WinPresentation.css'

export function WinPresentation({ win, reducedMotion, countSkipped = false, exiting = false, onCountComplete, onContinue }: {
  win: CabinetWinPlan
  reducedMotion: boolean
  countSkipped?: boolean
  exiting?: boolean
  onCountComplete?: () => void
  onContinue?: () => void
}) {
  const reported = useRef<CabinetWinPlan | null>(null)
  const finished = useRef(onCountComplete); finished.current = onCountComplete
  const end = win.banner?.manual ? win.banner.atMs + win.banner.countUpMs : winPresentationDuration(win)
  const elapsed = usePresentationClock(win, end, reducedMotion || countSkipped)
  const sample = sampleWinCounter(win, reducedMotion ? end : elapsed, countSkipped)
  useEffect(() => {
    if (win.banner && sample.complete && reported.current !== win) { reported.current = win; finished.current?.() }
  }, [sample.complete, win.banner])
  const visibleBanner = !!win.banner && (reducedMotion || countSkipped || elapsed >= win.banner.atMs)
  const fading = exiting || !!win.banner && !win.banner.manual && elapsed >= win.banner.atMs + win.banner.countUpMs + win.banner.holdMs
  return <div className={`cp-win-presentation${reducedMotion ? ' cp-win-presentation--reduced' : ''}`}>
    {!reducedMotion && win.wayGroups.map((group, index) => {
      const points = group.positions.map(cabinetPoint)
      const point = points.length ? { x: points.reduce((sum, p) => sum + p.x, 0) / points.length, y: points.reduce((sum, p) => sum + p.y, 0) / points.length } : { x: 250, y: 310 }
      // Deterministic offsets keep overlapping paid groups readable without cosmetic RNG.
      const offset = (index % 3 - 1) * 7
      const textWidth = Math.min(380, money(group.amountCents).length * 44 * .62)
      const x = Math.max(22 + textWidth / 2, Math.min(478 - textWidth / 2, point.x))
      const y = Math.max(168, Math.min(440, point.y + (index % 3 - 1) * 14))
      return <div className="cp-way-label" key={index} style={{ left: `${x / 5}%`, top: `${y / 5}%`, '--cp-way-color': group.color, '--cp-way-delay': `${group.atMs}ms`, '--cp-way-life': `${WAY_LABEL_MS}ms`, '--cp-way-offset': `${offset}px` } as CSSProperties}>
        <strong>{money(group.amountCents)}</strong>{group.ways !== undefined && <span>{group.ways.toLocaleString('en-US')} {group.ways === 1 ? 'WAY' : 'WAYS'}</span>}
      </div>
    })}
    {visibleBanner && win.banner && <div className={`cp-big-win cp-big-win--${sample.tier}${sample.complete ? ' cp-big-win--complete' : ''}${fading ? ' cp-big-win--exiting' : ''}`}>
      <div className="cp-big-win-rays" aria-hidden="true" />
      <button type="button" className="cp-big-win-panel" onClick={onContinue} aria-label={sample.complete ? 'Continue after win' : 'Finish win count'}>
        <span className="cp-big-win-title" key={sample.tier}>{winTierTitle(sample.tier ?? win.banner.tier)}</span>
        <strong className="cp-big-win-amount" aria-label={`Win ${money(win.amountCents)}`} aria-live="off">{money(sample.amountCents)}</strong>
        <span className="cp-big-win-hint">{sample.complete ? win.banner.manual ? 'CONTINUE' : 'WIN SECURED' : 'TAP TO FINISH COUNT'}</span>
      </button>
    </div>}
  </div>
}
