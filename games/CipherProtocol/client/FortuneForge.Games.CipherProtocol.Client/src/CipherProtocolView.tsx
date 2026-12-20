import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { GADGETS, GAME_TITLE, type CipherProtocolProps, type GameRules, type Position, type SymbolId } from './contracts.js'
import type { CipherController } from './useCipherProtocol.js'
import { CabinetSymbol } from './CabinetSymbol.js'
import { GadgetBay } from './GadgetBay.js'
import { WinPresentation } from './CabinetWinPresentation.js'
import { TotalWinPresentation } from './TotalWinPresentation.js'
import { CabinetFrame } from './CabinetFrame.js'
import { WagerControl } from './WagerControl.js'
import { formatMoneyCents as money } from './formatMoney.js'
import { CipherEventEffects } from './effects/EventEffects.js'
import { EFFECT_ATLASES, preloadEffectAtlases } from './effects/atlasRegistry.js'
import { CABINET_TIMING, departedCollectionPositions, eventPresentationPlan, gravityHiddenPositions } from './effects/eventPresentation.js'
import { cabinetPoint } from './effects/cabinetGeometry.js'
import { useCabinetGeometry } from './effects/useCabinetGeometry.js'
import { MusicToggle } from './MusicToggle.js'
import { warmReferenceAudio } from './audio/referenceVoiceBank.js'
import { ReelStrip } from './reels/ReelStrip.js'
import { RadioWinReaction } from './reactions/RadioWinReaction.js'
import backdrop from './assets/backdrop.png?no-inline'
import './styles.css'

const names: Record<SymbolId, string> = { TEN: '10', J: 'J', Q: 'Q', K: 'K', A: 'A', CASH: 'Cash', RADIO: 'Radio', GRENADE: 'Grenade', CHARGE: 'Bomb', DEVICE: 'Device', WILD: 'Wild', SCATTER: 'Breach', INTEL: 'Intel', CHIP: 'Upgrade' }
const same = (a: Position, b: Position) => a.reel === b.reel && a.row === b.row
function SpinGlyph({ busy, queued }: { busy: boolean; queued: boolean }) {
  return <svg className="cp-spin-icon" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
    {busy ? <g fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12H51V43H21ZM13 21V51H42" />{queued ? <path d="M27 28L34 35 45 22" /> : <path d="M29 28H43M36 21V35" />}</g>
      : <g fill="none" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 27A21 21 0 0 1 48 17L53 23M53 12V23H42" /><path d="M52 37A21 21 0 0 1 16 47L11 41M11 52V41H22" /></g>}
  </svg>
}
function Help({ onClose, rules }: { onClose: () => void; rules?: GameRules }) {
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => { close.current?.focus(); const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key) }, [onClose])
  return <div className="cp-modal-scrim"><section className="cp-modal cp-help" role="dialog" aria-modal="true" aria-labelledby="cp-help-title">
    <header><p className="cp-eyebrow">{GAME_TITLE} field manual</p><h2 id="cp-help-title">Read the operation</h2><button ref={close} type="button" onClick={onClose} aria-label="Close field manual">×</button></header>
    <p>Match symbols from the leftmost reel across at least three consecutive reels. Wilds substitute for paying symbols. After special symbols are collected, the remaining symbols drop and empty spaces refill before gadgets resolve.</p>
    <dl>
      <dt>Intel</dt><dd>Identifies a gadget on its reel’s mission terminal and decodes three cipher keys to charge it. Intel can arrive as a stack of one, two or three papers. Fully decoded gadgets deploy before wins are evaluated, then the terminal re-keys.</dd>
      <dt>EMP</dt><dd>Turns its reel Wild. Elite affects two reels.</dd>
      <dt>Drone</dt><dd>Deploys from its mission terminal and targets two cells, turning them Wild. Elite targets four cells.</dd>
      <dt>Hacker</dt><dd>Doubles that reel’s ways. Elite triples them; stacked symbols show the additional ways.</dd>
      <dt>Laser</dt><dd>Removes the lowest available paying symbol and refills those cells. During a bonus it stays removed. Elite removes two types.</dd>
      <dt>Decoy</dt><dd>Copies Wilds sideways. Elite copies to both sides.</dd>
      <dt>Upgrade chip</dt><dd>Upgrades its gadget to Elite for the remaining bonus.</dd>
      <dt>Vault breach</dt><dd>{rules ? `Three, four or five scatters award ${rules.bonusStartSpins.join(', ')} free spins respectively. Bonus scatters add spins, up to ${rules.maxBonusSpins} awarded spins per operation.` : 'Scatters award free spins and can extend an active bonus.'} Charge, Elite gadgets and removed symbols persist during the bonus.</dd>
    </dl>
    <p>Charged gadgets resolve in this order: {GADGETS.join(' → ')}. All completed board changes are evaluated together.</p>
    {rules && <><h3>Paytable / wager multipliers</h3><table className="cp-paytable"><thead><tr><th>Symbol</th><th>3 reels</th><th>4 reels</th><th>5 reels</th></tr></thead><tbody>{rules.paytable.map(row => <tr key={row.symbol}><th>{names[row.symbol]}</th><td>{row.three}×</td><td>{row.four}×</td><td>{row.five}×</td></tr>)}</tbody></table><p>Each matching way pays its listed rate. An all-Wild way also pays the highest five-reel symbol rate, alongside ordinary matching ways. Operation winnings are capped at {rules.maxWinMultiplier.toLocaleString()}× the locked wager.</p></>}
    <p>Every outcome, target, award and bonus change comes from the game service. A failed reply can be recovered with the same operation. Spin or Space during an operation queues one next spin. Win panels have separate controls to finish a count or continue.</p>
    <button type="button" onClick={onClose}>Return to operation</button>
  </section></div>
}

export function CipherProtocolView({ controller: c, renderShell, paymentAlerts }: { controller: CipherController } & Pick<CipherProtocolProps, 'renderShell' | 'paymentAlerts'>) {
  const { playfieldRef, geometry } = useCabinetGeometry()
  const [keyboardNavigation, setKeyboardNavigation] = useState(false)
  useEffect(() => {
    // Listen above the cabinet so the first Tab into it also gets a focus ring.
    const navigate = (event: KeyboardEvent) => { if (event.key === 'Tab') setKeyboardNavigation(true) }
    window.addEventListener('keydown', navigate, true)
    return () => window.removeEventListener('keydown', navigate, true)
  }, [])
  useEffect(() => { void preloadEffectAtlases(); void warmReferenceAudio() }, [])
  const closeHelp = useCallback(() => c.setHelpOpen(false), [c.setHelpOpen])
  const event = c.frame?.event
  const presentation = c.frame?.plan ?? (event ? eventPresentationPlan(event, EFFECT_ATLASES, { wagerCents: c.outcome?.wagerCents ?? c.wager, winningWays: c.outcome?.winningWays, maxPending: c.outcome?.events.some(item => item.type === 'max-win'), nextEvent: c.outcome?.events.find(item => item.sequence === event.sequence + 1) }) : undefined)
  const departed = event && c.outcome ? departedCollectionPositions(c.outcome.events, event, c.frame!.committed) : []
  const gravityHidden = event && !c.frame?.committed ? gravityHiddenPositions(event) : []
  const bonusActive = c.bonusRemaining !== null
  const activePositions = event?.type === 'win-evaluated' ? event.positions : []
  const scatterPoints = event?.type === 'bonus-retriggered' ? event.positions.map(position => cabinetPoint(position, geometry)) : []
  const extraPosition = scatterPoints.length ? { x: scatterPoints.reduce((total, point) => total + point.x, 0) / scatterPoints.length, y: scatterPoints.reduce((total, point) => total + point.y, 0) / scatterPoints.length } : { x: geometry.width / 2, y: geometry.height / 2 }
  const removedSymbols = event?.type === 'symbols-removed' ? [...new Set(event.positions.map(position => event.beforeBoard[position.reel][position.row]))] : []
  const buttonLabel = c.spinQueued ? 'Spin queued' : c.busy ? 'Queue next spin' : c.pending ? 'Recover spin' : bonusActive ? 'Continue bonus' : 'Spin'
  const canSpin = c.status === 'ready' && !!c.session && !c.notice && !c.helpOpen && (c.busy || c.session.enabled || !!c.pending)
  const content = <div data-keyboard-navigation={keyboardNavigation}
    onPointerDownCapture={() => setKeyboardNavigation(false)} className={`cipher-protocol${bonusActive ? ' cipher-protocol--bonus' : ''}${c.reducedMotion ? ' cipher-protocol--reduced' : ''}`}
    style={{ '--cp-backdrop': `url("${backdrop}")`, '--cp-collection-pulse': `${presentation?.collectionPulseMs ?? 0}ms`, '--cp-effect-start': `${presentation?.effectStartMs ?? 0}ms`, '--cp-effect-motion': `${presentation?.motionMs ?? 0}ms`, '--cp-ways-split-duration': `${CABINET_TIMING.waysSplitMs}ms` } as CSSProperties}>
    <main className="cp-shell">
      <RadioWinReaction reaction={c.radioReaction ?? null} onComplete={c.clearRadioReaction} />
      <h1 className="cp-sr-only">{GAME_TITLE}</h1>
      <p className="cp-sr-only" aria-live="polite">{c.busy ? event?.message ?? (c.requesting ? 'Awaiting the server result.' : 'Resolving operation.') : c.pending ? 'An interrupted operation is ready to recover.' : 'Ready.'}</p>
      <div className="cp-stage-layout">
        <section className="cp-stage" aria-label={`${GAME_TITLE} game board`} aria-busy={c.busy}>
          <div className="cp-playfield" ref={playfieldRef}>
            <div className="cp-gadget-bar" aria-label="Encrypted mission terminals">{c.gadgets.map((gadget, reel) => <GadgetBay key={reel} gadget={gadget} reel={reel} frame={c.frame} reducedMotion={c.reducedMotion} />)}</div>
            <div className={`cp-board${event?.type === 'win-evaluated' && !!event.amountCents ? ' cp-board--winning' : ''}`} role="group" aria-label="Five reels, four rows">{c.board.map((reel, reelIndex) => <div className="cp-reel" key={reelIndex} style={{ '--reel': reelIndex } as CSSProperties}>
              {c.reelMotion && <ReelStrip motion={c.reelMotion} reel={reelIndex} reducedMotion={c.reducedMotion} />}
              {reel.map((symbol, row) => {
                const cell = { reel: reelIndex, row }, targeted = event?.positions.some(p => same(p, cell)) ?? false
                const originalIntel = c.intelStacks.find(s => same(s, cell))?.amount ?? 1
                const launched = event?.type === 'intel-collected' && presentation?.initialChargeKnown ? presentation.intelFlights.filter(flight => same(flight.position, cell) && flight.launchMs <= (c.frame?.mark?.atMs ?? -1)).length : 0
                const intelAmount = Math.max(0, originalIntel - launched)
                const winDelay = presentation?.win?.wayGroups.find(group => group.positions.some(position => same(position, cell)))?.atMs ?? 0
                const dropping = gravityHidden.some(position => same(position, cell))
                const classes = ['cp-cell', symbol === 'WILD' ? 'cp-cell--wild' : '', dropping || departed.some(p => same(p, cell)) ? 'cp-cell--departed' : '', activePositions.some(p => same(p, cell)) ? 'cp-cell--winner' : '', targeted && !c.frame?.committed ? `cp-cell--${event?.type}` : '', targeted && c.frame?.committed ? 'cp-cell--impact' : ''].filter(Boolean).join(' ')
                return <div key={row} className={classes} data-reel={reelIndex} data-row={row} data-symbol={symbol} style={{ '--cp-win-delay': `${winDelay}ms` } as CSSProperties} aria-label={`Reel ${reelIndex + 1}, row ${row + 1}: ${names[symbol]}${symbol === 'INTEL' && intelAmount > 1 ? `, ${intelAmount} Intel` : ''}${c.multipliers[reelIndex] > 1 ? `, ${c.multipliers[reelIndex]} ways` : ''}`}>
                  <CabinetSymbol symbol={symbol} ways={c.multipliers[reelIndex]} intelAmount={intelAmount} />
                </div>
              })}
            </div>)}<CabinetFrame /></div>
            <CipherEventEffects c={c} geometry={geometry} />
          </div>
          {event?.type === 'symbols-removed' && <div className="cp-event-panel"><span>LASER / SYMBOL REMOVAL</span><div className="cp-removed-symbols">{removedSymbols.map(symbol => <span className="cp-removed-symbol" key={symbol} aria-label={`${names[symbol]} removed`}><CabinetSymbol symbol={symbol} /></span>)}</div><small>{bonusActive ? 'Removed for the remainder of this bonus' : 'Board refilled before evaluation'}</small></div>}
          {event?.type === 'bonus-retriggered' && (event.awardedSpins != null && event.awardedSpins > 0 ? <div key={`${c.outcome?.spinId}:${event.sequence}`} className="cp-extra-fs" style={{ left: `${extraPosition.x / geometry.width * 100}%`, top: `${extraPosition.y / geometry.height * 100}%`, visibility: geometry.ready ? 'visible' : 'hidden' }} aria-label={`${event.awardedSpins} extra spins`}>+{event.awardedSpins} FS</div> : <div className="cp-event-ribbon">ADDITIONAL SPINS / {event.remainingSpins} REMAINING</div>)}
          {presentation?.win && <WinPresentation key={`${c.outcome?.spinId ?? 'round'}:${event?.sequence}`} win={presentation.win} geometry={geometry} reducedMotion={c.reducedMotion} countSkipped={c.frame?.countSkipped} exiting={c.frame?.winContinued} onCountComplete={c.completeWinCount} onContinue={c.continueWin} />}
        </section>
        {bonusActive && <aside className="cp-bonus-strip" aria-label="Bonus progress"><span>VAULT BREACH</span><strong>{c.bonusRemaining}<small>spins left</small></strong><b>{money(c.bonusTotal)}</b>{!!c.banned.length && <p>Removed: {c.banned.join(' / ')}</p>}</aside>}
      </div>
      <div className="cp-controls"><div className="cp-wallet"><span>Balance</span><strong>{c.session ? money(c.session.balanceCents) : '—'}</strong></div><div className="cp-last-win"><span>Last win</span><strong>{money(c.win)}</strong></div>
        <WagerControl value={c.wager} allowedAmounts={c.session?.allowedWagersCents ?? []} disabled={c.busy || c.spinQueued || bonusActive || !c.session || !!c.pending} locked={bonusActive} onChange={c.setWager} />
        <button className={`cp-spin${c.busy ? ' cp-spin--busy' : ''}${c.spinQueued ? ' cp-spin--queued' : ''}`} type="button" onClick={() => { void c.spin() }} disabled={!canSpin} aria-label={buttonLabel} aria-pressed={!!c.spinQueued} title={buttonLabel}><SpinGlyph busy={c.busy} queued={!!c.spinQueued} />{c.spinQueued && <span className="cp-spin-queue-label" role="status">Queued</span>}</button>
        <div className="cp-utility"><button type="button" onClick={() => c.setHelpOpen(true)} aria-label="Open field manual">?</button><MusicToggle muted={c.musicMuted} onToggle={c.toggleMusicMuted} />{paymentAlerts}</div>
      </div>
      {(c.error || c.status === 'locked') && <div className="cp-error" role="status"><p>{c.status === 'locked' ? `Connect an authenticated Fortune Forge session to play ${GAME_TITLE}.` : c.error}</p>{!c.busy && <button type="button" onClick={() => { void c.load() }}>Reconnect</button>}</div>}
      {c.status === 'ready' && !c.session?.enabled && !c.pending && <p className="cp-paused" role="status">New paid operations are currently paused.</p>}
    </main>
    {c.notice?.kind === 'intro' && <div className="cp-modal-scrim"><section className="cp-modal cp-notice" role="dialog" aria-modal="true" aria-labelledby="cp-notice-title"><p className="cp-eyebrow">Access granted</p><h2 id="cp-notice-title">{c.notice.title}</h2><p>{c.notice.detail}</p><button type="button" autoFocus onClick={c.dismissNotice}>Begin operation</button></section></div>}
    {c.notice?.kind === 'summary' && <TotalWinPresentation amountCents={c.bonusTotal} reducedMotion={c.reducedMotion} onContinue={c.dismissNotice} onCountComplete={c.finishNoticeCount} />}
    {c.helpOpen && <Help onClose={closeHelp} rules={c.session?.rules} />}
  </div>
  return renderShell ? renderShell({ balance: c.session ? c.session.balanceCents / 100 : 0, onNavigate: c.pause, children: content }) : content
}
