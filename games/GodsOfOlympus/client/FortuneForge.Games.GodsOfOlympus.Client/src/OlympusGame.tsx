import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { SlotMachine, WinHelpDialog, usePrefersReducedMotion, type GridPosition } from '@fortuneforge/slot-client-core'
import { createOlympusApi, type OlympusFetch, type OlympusResult, type OlympusState } from './api'
import { GODS_OF_OLYMPUS_EXPERIENCE_SET as experience } from './manifest'
import { GODS_TUMBLE_INITIAL_REELS, GODS_TUMBLE_MULTIPLIERS } from './tumble'
import { GodsTumbleAwardBadge } from './GodsTumbleAwardBadge'
import { OlympusCouncil, OlympusCouncilDialog, OlympusProgressSeal, OlympusGuide } from './OlympusCouncil'
import { OlympusControls } from './OlympusControls'
import { OlympusAudioSettings } from './OlympusAudioSettings'
import { useOlympusAudio } from './useOlympusAudio'
import { OlympusReel } from './OlympusReel'
import { OlympusOrbIndicator } from './OlympusOrbIndicator'
import { OlympusPowerEffect, OLYMPUS_POWER_TIMING } from './OlympusPowerEffect'
import { OLYMPUS_REEL_MOTION, olympusLandingDuration } from './olympusReelMotion'
import { useOlympusLayout } from './useOlympusLayout'
import { olympusBackdrop } from './olympusBackdrops'
import { OlympusCelebrationDialog, OlympusCountUp, OlympusMultiplierCollection, formatOlympusCents, OLYMPUS_WIN_TIMING, olympusWinCelebration,
  type OlympusCelebration, type OlympusCollectedCoin } from './OlympusWinPresentation'
import type { OlympusGod } from './divine'
import '@fortuneforge/slot-client-core/styles/machine.css'
import '@fortuneforge/slot-client-core/styles/machineOverrides.css'
import '@fortuneforge/slot-client-core/styles/dialogs.css'
import './olympusGame.css'
import './olympusReferencePresentation.css'

export type OlympusGameProps = {
  account?: { userId: string; balances: { slotsCredits: number } }
  authenticatedFetch?: OlympusFetch
  renderShell?: (props: { balance: number; onNavigate: () => void; children: ReactNode }) => ReactNode
  onSpinStateChange?: (busy: boolean) => void
}
const money = (amount: number) => new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR' }).format(amount)
const initial = () => GODS_TUMBLE_INITIAL_REELS.map(column => [...column])

/** Paid tumble presentation and owed Trial playback, driven exclusively by the package's validated replies. */
export function OlympusGame(props: OlympusGameProps) {
  const { account, authenticatedFetch } = props
  const api = useMemo(() => account && authenticatedFetch ? createOlympusApi(authenticatedFetch, account.userId) : null, [account?.userId, authenticatedFetch])
  const audio = useOlympusAudio()
  const reduced = usePrefersReducedMotion()
  const [state, setState] = useState<OlympusState | null>(null)
  const [result, setResult] = useState<OlympusResult | null>(null)
  const [reels, setReels] = useState<string[][]>(initial)
  const [cleared, setCleared] = useState<readonly GridPosition[]>([])
  const [dropRows, setDropRows] = useState<number[][]>([])
  const [stepAward, setStepAward] = useState(0)
  const [stepIndex, setStepIndex] = useState(0)
  const [balance, setBalance] = useState(account?.balances.slotsCredits ?? 0)
  const [wagerIndex, setWagerIndex] = useState(5)
  const [busy, setBusy] = useState(false)
  const [auto, setAuto] = useState(false)
  const [help, setHelp] = useState(false)
  const [settings, setSettings] = useState(false)
  const [councilOpen, setCouncilOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [ready, setReady] = useState(false)
  const [selectedGod, setSelectedGod] = useState<OlympusGod | null>(null)
  const [effect, setEffect] = useState<OlympusGod | 'multiplier' | null>(null)
  const [shownMultiplier, setShownMultiplier] = useState(1)
  const [celebration, setCelebration] = useState<OlympusCelebration | null>(null)
  const [phase, setPhase] = useState<'idle' | 'spin' | 'land' | 'win' | 'clear' | 'drop' | 'power' | 'collect'>('idle')
  const [tumblePoints, setTumblePoints] = useState(0)
  const [collectedCoins, setCollectedCoins] = useState<OlympusCollectedCoin[]>([])
  const [multiplierFrom, setMultiplierFrom] = useState(0)
  const [revealImmediately, setRevealImmediately] = useState(false)
  const active = useRef({ api, alive: false })
  const spinning = useRef(false)
  const skip = useRef(false)
  const wake = useRef<(() => void) | null>(null)
  const { gameRef, stageRef } = useOlympusLayout(reels[0]?.length === 6)
  const spinRef = useRef<() => void>(() => {})
  const helpClose = useRef<HTMLButtonElement>(null)
  const audioStarted = useRef(false)
  const { playCue, startLoop, stopLoop, stopResultCues } = audio
  const countAudio = useCallback((counting: boolean) => {
    if (counting) startLoop('win-count')
    else stopLoop('win-count')
  }, [startLoop, stopLoop])
  const tierAudio = useCallback((tier: NonNullable<OlympusCelebration['tier']>) => {
    playCue(tier === 'ultimate' ? 'ultimate-win' : tier === 'legendary' ? 'legendary-win' : tier === 'mega' ? 'mega-win' : 'big-win')
  }, [playCue])
  function restore(next: OlympusState) { setState(next); setSelectedGod(next.divine?.god ?? null); if (next.slotsCreditsBalance !== null) setBalance(next.slotsCreditsBalance) }
  function finish(next: OlympusResult) {
    restore(next); setResult(next)
    setReels((next.olympusTumble?.steps.at(-1)?.reels ?? next.olympusTumble?.divine?.power?.reels ?? next.reels).map(column => [...column]))
    setCleared([]); setDropRows([]); setStepAward(0)
    setEffect(null); setShownMultiplier(next.olympusTumble?.multiplier ?? 1)
    setPhase('idle'); setTumblePoints(next.payout.totalPoints); setCollectedCoins([])
    if (next.divine && next.freeSpinsAwarded > 0) {
      stopResultCues()
      setAuto(false); setCelebration({ title: 'CONGRATULATIONS!',
        spins: next.freeSpinsAwarded,
        text: 'YOU HAVE WON', detail: next.isFreeSpin ? 'YOUR MULTIPLIER STAYS WITH YOU' : undefined })
    } else if (next.olympusTumble?.divine?.context.isBonus && !next.divine?.remaining) {
      stopResultCues(); setAuto(false); setCelebration({title: 'CONGRATULATIONS!', text: 'YOU HAVE WON',
        detail: `IN ${next.olympusTumble.divine.context.spinsPlayed + 1} FREE SPINS`, points: next.divine?.awardedPoints ?? next.payout.totalPoints})
    } else if (next.payout.totalPoints >= next.wagerPoints * 8) {
      setAuto(false); setCelebration(olympusWinCelebration(next.payout.totalPoints, next.wagerPoints))
    } else if (next.payout.totalPoints > 0) playCue(next.payout.totalPoints >= next.wagerPoints * 5 ? 'premium-win' : 'low-win')
  }
  useEffect(() => {
    const request = { api, alive: true }; active.current = request
    const abort = new AbortController()
    spinning.current = false; wake.current?.(); skip.current = false; audioStarted.current = false
    setBusy(false); setAuto(false); setState(null); setReady(false); setResult(null); setError(null); setCouncilOpen(false)
    setSelectedGod(null); setCelebration(null); setEffect(null); setShownMultiplier(1)
    setPhase('idle'); setTumblePoints(0); setCollectedCoins([])
    setRevealImmediately(false)
    setCleared([]); setDropRows([]); setStepAward(0); setReels(initial()); setBalance(account?.balances.slotsCredits ?? 0)
    if (api) void (async () => {
      try {
        const next = await api.state(abort.signal)
        if (!request.alive) return
        restore(next)
        if (next.freeSpinsRemaining > 0 && !next.divine?.remaining) setReels(experience.rules.initialReels.map(column => [...column]))
        if (api.pending()) {
          spinning.current = true; setBusy(true)
          const saved = await api.resume()
          if (!request.alive) return
          finish(saved)
          const latest = await api.state(abort.signal)
          if (!request.alive) return
          restore(latest)
        }
        setReady(true)
      } catch (issue) { if (request.alive) setError(issue instanceof Error ? issue.message : 'Your Olympian progress could not be restored.') }
      finally { if (request.alive) { spinning.current = false; setBusy(false) } }
    })()
    return () => {
      request.alive = false; abort.abort(); wake.current?.()
      for (const cue of ['reel-spin', 'special-reel-spin', 'ambience', 'special-ambience', 'win-count']) stopLoop(cue)
      stopResultCues()
    }
  }, [api, reload, stopLoop])
  useEffect(() => { props.onSpinStateChange?.(busy); return () => props.onSpinStateChange?.(false) }, [busy, props.onSpinStateChange])
  useEffect(() => {
    if (audioStarted.current) startLoop(state?.freeSpinsRemaining ? 'special-ambience' : 'ambience')
  }, [state?.freeSpinsRemaining, audio.preferences.mode, audio.musicMuted, startLoop])
  useEffect(() => {
    if (ready && state?.divine?.remaining && !state.divine.god && !selectedGod && !celebration) setCouncilOpen(true)
  }, [ready, state?.divine?.remaining, state?.divine?.god, selectedGod, celebration])
  const pending = api?.pending()
  const wager = pending?.wagerPoints ?? (state?.freeSpinsRemaining ? state.freeSpinWagerPoints! : experience.rules.wagerOptions[wagerIndex])
  async function pause(ms: number) {
    if (skip.current || reduced) return
    await new Promise<void>(resolve => {
      const done = () => { clearTimeout(timer); wake.current = null; resolve() }
      const timer = window.setTimeout(done, ms); wake.current = done
    })
  }
  async function spin() {
    if (spinning.current) { playCue('button-click'); skip.current = true; setRevealImmediately(true); wake.current?.(); return }
    if (!api || active.current.api !== api || !ready || !state || help || settings || councilOpen || celebration) return
    const request = active.current, saved = api.pending()
    const free = saved?.useFreeSpin ?? state.freeSpinsRemaining > 0
    const patron = state.divine?.god ?? selectedGod
    if (!saved && state.divine?.remaining && !patron) { setAuto(false); return }
    if (!saved && !free && balance < wager * .25) { setAuto(false); setError('Add slot credits before placing this wager.'); return }
    spinning.current = true; skip.current = false; setBusy(true); setError(null); setResult(null); setStepIndex(0)
    const spinStartedAt = performance.now()
    setPhase('spin'); setTumblePoints(0); setCollectedCoins([])
    setRevealImmediately(false)
    setEffect(null); setShownMultiplier(state.divine?.remaining ? state.divine.multiplier : 1)
    audioStarted.current = true
    stopResultCues(); startLoop(free ? 'special-ambience' : 'ambience'); playCue('lever-pull')
    const loop = free ? 'special-reel-spin' : 'reel-spin'; startLoop(loop)
    const current = () => request.alive && active.current === request
    try {
      const next = saved ? await api.resume() : await api.spin(wager, free, false,
        state.divine?.remaining && !state.divine.god ? patron ?? undefined : undefined)
      if (!current()) return
      await pause(Math.max(0, OLYMPUS_REEL_MOTION.minimumSpinMs - (performance.now() - spinStartedAt)))
      if (!current()) return
      setReels(next.reels.map(column => [...column])); setPhase('land'); stopLoop(loop)
      if (skip.current || reduced) playCue(free ? 'special-reel-stop' : 'reel-stop')
      if (next.reels.flat().filter(symbol => symbol === 'FREE').length >= 3) playCue('scatter-land')
      await pause(olympusLandingDuration(next.reels.length))
      if (!current()) return
      const power = next.olympusTumble?.divine?.power
      if (power) {
        setEffect(power.god); setPhase('power'); setCleared(power.positions); playCue(`patron-${power.god}`)
        await pause(OLYMPUS_POWER_TIMING.charge)
        if (!current()) return
        setReels(power.reels.map(column => [...column]))
        await pause(OLYMPUS_POWER_TIMING.reveal)
        if (!current()) return
        setEffect(null); setCleared([])
      }
      let runningPoints = 0
      if (next.olympusTumble) for (const [index, step] of next.olympusTumble.steps.entries()) {
        if (!current() || skip.current || reduced) break
        setStepIndex(index + 1); setPhase('win'); setCleared(step.cleared); setDropRows([]); setStepAward(step.amountPoints)
        runningPoints += step.amountPoints; setTumblePoints(runningPoints)
        stopResultCues(); playCue('tumble-win'); await pause(OLYMPUS_WIN_TIMING.hold)
        if (!current()) return
        setPhase('clear'); playCue(['tumble-clear', 'tumble-clear-2', 'tumble-clear-3'][index % 3]); await pause(OLYMPUS_WIN_TIMING.clear)
        if (!current()) return
        setCleared([]); setStepAward(0); setPhase('drop'); setReels(step.reels.map(column => [...column])); setDropRows(step.dropRows)
        playCue(['tumble-drop', 'tumble-drop-2', 'tumble-drop-3'][index % 3]); await pause(OLYMPUS_WIN_TIMING.refill)
      }
      if (current() && next.olympusTumble && (next.olympusTumble.multiplier ?? 1) > 1 && next.payout.totalPoints > 0) {
        const final = next.olympusTumble.steps.at(-1)?.reels ?? next.olympusTumble.divine?.power?.reels ?? next.reels
        setCollectedCoins(final.flatMap((column, reel) => column.flatMap((symbol, row) => {
          const value = GODS_TUMBLE_MULTIPLIERS[symbol as keyof typeof GODS_TUMBLE_MULTIPLIERS]
          return value ? [{ reel, row, value }] : []
        })))
        setMultiplierFrom(next.olympusTumble.divine?.context.isBonus ? next.olympusTumble.divine.context.multiplierBefore : 0)
        setCleared([]); setStepAward(0); setPhase('collect'); setEffect('multiplier'); setShownMultiplier(next.olympusTumble.multiplier!)
        playCue('multiplier-collect'); await pause(1450)
      }
      if (current()) finish(next)
    } catch (issue) {
      if (current()) { setAuto(false); setError(issue instanceof Error ? issue.message : 'Reconnect to recover the saved Olympian round.') }
    } finally {
      if (current()) { spinning.current = false; skip.current = false; setBusy(false); setPhase('idle'); setCleared([]); setDropRows([]); setEffect(null); stopLoop(loop) }
    }
  }
  spinRef.current = () => { void spin() }
  useEffect(() => {
    if (!auto || busy || !ready || help || settings || councilOpen || error || celebration || state?.divine?.remaining && !state.divine.god && !selectedGod) return
    const timer = window.setTimeout(() => spinRef.current(), 1000)
    return () => clearTimeout(timer)
  }, [auto, busy, ready, help, settings, councilOpen, error, result, celebration, selectedGod, state])
  const onNavigate = () => { setAuto(false); if (spinning.current) { skip.current = true; wake.current?.() } }
  const openHelp = () => { onNavigate(); playCue('button-click'); setHelp(true) }
  const keys = useRef<(event: KeyboardEvent) => void>(() => {})
  keys.current = event => {
    if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || (event.target as Element)?.closest?.('button,input,select,textarea,a,[contenteditable=true]')) return
    if (event.key.toLowerCase() === 'm') audio.toggleMuted()
    else if (!help && !settings && !councilOpen && !celebration && event.code === 'Space') { event.preventDefault(); spinRef.current() }
    else if (!help && !settings && !councilOpen && !celebration && event.key === '?') openHelp()
  }
  useEffect(() => { const handler = (event: KeyboardEvent) => keys.current(event); window.addEventListener('keydown', handler); return () => window.removeEventListener('keydown', handler) }, [])
  const clearing = new Set(cleared.map(cell => `${cell.reel}:${cell.row}`))
  const columns = reels.length, rows = reels[0]?.length ?? 5
  const totalPopup = !busy && !celebration && Boolean(result?.payout.totalPoints)
  const popupPoints = stepAward > 0 ? stepAward : totalPopup ? result!.payout.totalPoints : 0
  const headerMultiplier = busy ? shownMultiplier : state?.divine?.remaining ? state.divine.multiplier : result?.olympusTumble?.multiplier ?? 1
  const councilGod = state?.divine?.remaining ? state.divine.god ?? selectedGod : null
  const content = <div ref={gameRef} className="slots-page olympus-game" data-slot-theme={experience.cabinet.id} data-game-busy={busy || undefined} data-expanded={reels[0]?.length === 6 || undefined}
    data-reveal-immediately={revealImmediately || reduced || undefined}
    data-council={state?.divine?.remaining ? councilGod ?? 'awaiting' : undefined} data-effect={effect ?? undefined} data-phase={phase}
    style={{ '--olympus-backdrop': `url("${olympusBackdrop(councilGod)}")`, '--slot-symbol-rows': rows,
      '--olympus-win-hold': `${OLYMPUS_WIN_TIMING.hold}ms`, '--olympus-clear-time': `${OLYMPUS_WIN_TIMING.clear}ms`,
      '--olympus-power-duration': `${OLYMPUS_POWER_TIMING.charge + OLYMPUS_POWER_TIMING.reveal}ms` } as CSSProperties}>
    <header className="olympus-game__header">
      <div className="olympus-game__brand"><h1 className="olympus-game__accessible">Gods of Olympus</h1>
        <img src={experience.cabinet.titleArtwork?.src} width={640} height={328} alt="" />
      <div className={`olympus-game__tumble-total ${tumblePoints ? 'has-win' : ''}`} aria-live="polite">
        <small>WIN</small>
        <strong><OlympusCountUp value={tumblePoints * 25} duration={busy ? 550 : 800} instant={reduced || revealImmediately || phase === 'spin'} format={formatOlympusCents} /></strong>
      </div></div>
    </header>
    <main className="olympus-game__temple">
      <div ref={stageRef} className="olympus-game__stage"><div className="olympus-game__cabinet" aria-busy={busy}>
        <div className="olympus-game__board">
        <div className="olympus-cabinet-marker olympus-cabinet-marker--sparks">
          {state?.councilRules && <OlympusProgressSeal state={state.divine} rules={state.councilRules}
            disabled={!ready || busy || Boolean(celebration)} onOpen={() => { onNavigate(); playCue('button-click'); setCouncilOpen(true) }} />}
        </div>
        <div className="olympus-game__multiplier olympus-cabinet-marker olympus-cabinet-marker--multiplier" aria-label={`Multiplier ${headerMultiplier} times`}>
          <OlympusOrbIndicator label="MULTIPLIER">
            <strong><OlympusCountUp value={headerMultiplier} startAt={1} duration={500} instant={reduced || revealImmediately} />×</strong>
          </OlympusOrbIndicator>
        </div>
        {effect && effect !== 'multiplier' && <OlympusPowerEffect god={effect} positions={cleared} columns={columns} rows={rows} instant={reduced || revealImmediately} />}
        {effect === 'multiplier' && <OlympusMultiplierCollection coins={collectedCoins} columns={columns} rows={rows} multiplier={shownMultiplier}
          from={multiplierFrom} prizePoints={tumblePoints} instant={reduced || revealImmediately} />}
        <SlotMachine cabinetTheme={experience.cabinet} reelCount={columns} renderReel={column => <OlympusReel column={reels[column]} index={column} phase={phase}
          cleared={clearing} drops={dropRows[column] ?? []} step={stepIndex} instant={reduced || revealImmediately}
          onLand={() => playCue(state?.freeSpinsRemaining ? 'special-reel-stop' : 'reel-stop')} />}
          reelOverlay={popupPoints > 0 ? <GodsTumbleAwardBadge key={totalPopup ? `total:${result!.spinId}` : `tumble:${stepIndex}`}
            positions={totalPopup ? [] : cleared} columns={columns} rows={rows} amount={money(popupPoints * .25)} amountPoints={popupPoints}
            total={totalPopup} instant={reduced || revealImmediately} onCountingChange={countAudio} /> : null} />
        </div>
      <OlympusControls balanceCents={Math.round(balance * 100)} wagerPoints={wager} wagerIndex={wagerIndex} wagerOptions={experience.rules.wagerOptions}
        onSelectWager={index => { if (!spinning.current && !pending && !state?.freeSpinsRemaining && index >= 0 && index < experience.rules.wagerOptions.length) setWagerIndex(index) }}
        disabled={!ready || help || settings || councilOpen || Boolean(celebration) || Boolean(state?.divine?.remaining && !state.divine.god && !selectedGod && !pending)} wagerLocked={Boolean(pending || state?.freeSpinsRemaining)} freeSpins={state?.freeSpinsRemaining ?? 0}
        auto={auto} onAutoChange={setAuto} busy={busy} stopRequested={busy && revealImmediately}
        onControlSound={() => playCue('bet-step')} onSpin={() => { void spin() }}
        onHelp={openHelp} onSettings={() => { onNavigate(); playCue('button-click'); setSettings(true) }} />
      </div></div>
      {error && <div className="olympus-game__score"><p role="alert">{error} <button onClick={() => setReload(value => value + 1)} disabled={busy}>Reconnect / recover</button></p></div>}
    </main>
    <OlympusCouncilDialog open={councilOpen} choosing={Boolean(state?.divine?.remaining && !state.divine.god)} onClose={() => setCouncilOpen(false)}>
      {state?.councilRules && <OlympusCouncil state={state.divine} rules={state.councilRules} selected={selectedGod} disabled={!ready || busy || Boolean(pending) || Boolean(celebration)}
        onChoose={god => {setSelectedGod(god); setCouncilOpen(false); playCue('button-click')}} />}
    </OlympusCouncilDialog>
    <WinHelpDialog isOpen={help} theme="gods-of-olympus" title="The Olympian Guide" eyebrow="Gods of Olympus" closeButtonRef={helpClose} onClose={() => setHelp(false)}>
      <OlympusGuide rules={state?.councilRules} state={state?.divine} />
    </WinHelpDialog>
    <OlympusAudioSettings open={settings} onClose={() => setSettings(false)} volume={audio.preferences.volume}
      musicMuted={audio.musicMuted} muted={audio.preferences.mode === 'muted'} onToggleMusic={audio.toggleMusicMuted}
      onToggleMuted={audio.toggleMuted} onVolumeChange={audio.setVolume} />
    <OlympusCelebrationDialog celebration={celebration} onCountingChange={countAudio} onTierChange={tierAudio} onClose={() => { stopResultCues(); playCue('button-click'); setCelebration(null) }} />
  </div>
  return props.renderShell ? props.renderShell({ balance, onNavigate, children: content }) : content
}
