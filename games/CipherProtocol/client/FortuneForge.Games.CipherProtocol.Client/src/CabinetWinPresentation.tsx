import { useEffect, useRef, type CSSProperties } from 'react'
import { formatMoneyCents as money } from './formatMoney.js'
import { cabinetPoint, EMPTY_CABINET_GEOMETRY, type CabinetGeometry } from './effects/cabinetGeometry.js'
import { sampleWinCounter, WAY_LABEL_MS, winPresentationDuration, winTierTitle, type CabinetWinPlan } from './winPresentation.js'
import { usePresentationClock } from './usePresentationClock.js'
import './WinPresentation.css'

export function WinPresentation({ win, geometry = EMPTY_CABINET_GEOMETRY, reducedMotion, countSkipped = false, exiting = false, onCountComplete, onContinue }: {
  win: CabinetWinPlan
  geometry?: CabinetGeometry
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
      const points = group.positions.map(position => cabinetPoint(position, geometry))
      const window = geometry.reelWindow
      const point = points.length ? { x: points.reduce((sum, p) => sum + p.x, 0) / points.length, y: points.reduce((sum, p) => sum + p.y, 0) / points.length } : { x: window.x + window.width / 2, y: window.y + window.height / 2 }
      // Deterministic offsets keep overlapping paid groups readable without cosmetic RNG.
      const offset = (index % 3 - 1) * 7
      const textWidth = Math.min(window.width * .8, money(group.amountCents).length * geometry.width * .088 * .62)
      const x = Math.max(window.x + textWidth / 2, Math.min(window.x + window.width - textWidth / 2, point.x))
      const y = Math.max(window.y, Math.min(window.y + window.height, point.y + (index % 3 - 1) * geometry.height * .028))
      return <div className="cp-way-label" key={index} style={{ left: `${x / geometry.width * 100}%`, top: `${y / geometry.height * 100}%`, visibility: geometry.ready ? 'visible' : 'hidden', '--cp-way-color': group.color, '--cp-way-delay': `${group.atMs}ms`, '--cp-way-life': `${WAY_LABEL_MS}ms`, '--cp-way-offset': `${offset}px` } as CSSProperties}>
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
