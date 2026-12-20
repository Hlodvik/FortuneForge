import { useEffect, useRef, useState, type ReactNode } from 'react'
import { lineLabel } from './contract.js'
import type { Transport } from './api.js'
import { AutoPlay, Dial, Guide } from './Controls.js'
import { Reels, Sparks, usePayline } from './Reels.js'
import { credits, money, useRound } from './useRound.js'
import logo from './assets/prismfall/logo.webp'
import './prismfall.css'

type Props = {
  account?: { userId: string; balances: { slotsCredits: number } }
  authenticatedFetch: Transport
  renderShell?: (options: { balance: number; onNavigate: () => void; children: ReactNode }) => ReactNode
  onSpinStateChange?: (busy: boolean) => void
  demoMode?: boolean
}

function WinMeter({ value }: { value: number }) {
  const [display, setDisplay] = useState(value)
  useEffect(() => {
    if (!value || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setDisplay(value)
      return
    }
    const start = performance.now()
    let animation: number
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / 460)
      setDisplay(value * (1 - (1 - progress) ** 3))
      if (progress < 1) animation = requestAnimationFrame(tick)
    }
    animation = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(animation)
  }, [value])
  return <strong>{money(display)}</strong>
}

function Screen({ account, authenticatedFetch, renderShell, onSpinStateChange }: Props & { account: NonNullable<Props['account']> }) {
  const root = useRef<HTMLDivElement>(null)
  const [popup, open] = useState<'guide' | 'auto'>()
  const [full, fullscreen] = useState(false)
  const round = useRound(account.userId, authenticatedFetch, onSpinStateChange)
  const { rules, busy, bet, blocked, remaining, pending, carry, fast, balance, error, win, frame } = round
  const line = usePayline(frame)
  const locked = busy || !!remaining || !!pending || carry || !rules
  const lockBet = busy || !!remaining || !!pending || !!round.carriedWager || !rules
  const canSpin = !busy && !blocked && !!rules
  const big = round.multiple >= 10 && frame.phase === 'show' && !frame.step?.expanded.length
  const spinLabel = remaining ? 'Stop autoplay' : pending ? 'Recover spin' : carry ? 'Finish Ocean Odyssey bonus' : 'Spin'
  const message = (error && pending ? 'Reconnect with the spin button to resume your bet' : error) || round.notice || (!rules ? 'Connecting…' :
    round.needsReview ? 'Contact support about your saved bonus' : !busy && pending ? 'Resume your saved spin' : !busy && carry ? 'Finish your Ocean Odyssey bonus' :
    blocked && !busy ? 'Balance too low for this bet' :
    line ? lineLabel(rules, line.line) + '  ' + (line.direction === 'left' ? '→' : '←') + '  ' +
      money(credits(line.awardPoints, rules)) :
    remaining ? remaining + ' spins remaining' : '')

  useEffect(() => {
    function onFullscreen() { fullscreen(document.fullscreenElement === root.current) }
    document.addEventListener('fullscreenchange', onFullscreen)
    return () => document.removeEventListener('fullscreenchange', onFullscreen)
  }, [])
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (popup || event.repeat || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
        document.querySelector('dialog[open]') || (event.target instanceof Element &&
          event.target.closest('input, textarea, select, a, button, [contenteditable]'))) return
      if (event.code === 'Space') {
        event.preventDefault()
        if (remaining) round.stop()
        else if (canSpin && !pending && !carry) void round.spin()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [popup, remaining, round.spin, round.stop, canSpin, pending, carry])

  const content = <div ref={root} className="pf-game" data-phase={frame.phase} aria-label="Prismfall">
    <div className="pf-sky" aria-hidden="true" />
    <main className="pf-stage">
      <img className="pf-logo" src={logo} alt="Prismfall" draggable={false} />
      <Reels frame={frame} rules={rules} win={line} />
      {big && <div className="pf-prize" key={win} aria-live="polite">
        <Sparks count={36} />
        <span>{round.multiple >= 50 ? 'Mega win' : 'Big win'}</span><strong>{money(win)}</strong>
      </div>}
      <div role="status" className={'pf-message' + (error ? ' pf-error' : '')}>
        <span>{message}</span>
        {!!error && !rules && <button onClick={() => void round.refresh()}>Reconnect</button>}
      </div>
      <div className="pf-controls">
        <div className="pf-bet">
          <Dial label="Decrease bet" icon="minus" disabled={lockBet || !round.betIndex}
            action={() => round.changeBet(round.betIndex - 1)} />
          <div className="pf-meter"><span>Bet</span><strong>{rules ? money(bet) : '—'}</strong></div>
          <Dial label="Increase bet" icon="plus" disabled={lockBet || round.betIndex === round.bets.length - 1}
            action={() => round.changeBet(round.betIndex + 1)} />
        </div>
        <div className="pf-actions">
          <Dial icon="fast" label="Turbo" pressed={fast} action={() => round.setFast(!fast)} />
          <Dial icon={remaining ? 'stop' : 'spin'} className="pf-spin" label={spinLabel}
            action={() => remaining ? round.stop() : void round.spin()} disabled={!remaining && !canSpin} />
          <Dial icon="auto" label={remaining ? 'Stop automatic spins' : 'Autoplay'}
            text={remaining || undefined} pressed={!!remaining} disabled={!remaining && (locked || blocked)}
            action={() => remaining ? round.stop() : open('auto')} />
        </div>
        <div className="pf-totals">
          <div className="pf-meter pf-win"><span>Win</span><WinMeter value={win} /></div>
          <div className="pf-meter"><span>Balance</span><strong>{money(balance ?? account.balances.slotsCredits)}</strong></div>
        </div>
      </div>
    </main>
    <div className="pf-tools">
      <Dial icon="info" label="Paytable and rules" action={() => open('guide')} disabled={busy || !!remaining || !rules} />
      {document.fullscreenEnabled && <Dial icon={full ? 'shrink' : 'expand'} label={full ? 'Exit fullscreen' : 'Fullscreen'}
        action={() => void (full ? document.exitFullscreen() : root.current?.requestFullscreen())?.catch(() => {})} />}
    </div>
    {rules && popup === 'guide' && <Guide rules={rules} bet={bet} close={() => open(undefined)} />}
    {rules && popup === 'auto' && <AutoPlay balance={balance!} bet={bet} close={() => open(undefined)}
      start={count => { open(undefined); round.setRemaining(count) }} />}
  </div>

  return renderShell ? renderShell({
    balance: balance ?? account.balances.slotsCredits, onNavigate: round.stop, children: content,
  }) : content
}

export function Prismfall(props: Props) {
  if (!props.account?.userId || props.demoMode || !props.authenticatedFetch)
    return <p role="alert">Sign in to play Prismfall with your slot balance.</p>
  return <Screen {...props} account={props.account} key={props.account.userId} />
}
