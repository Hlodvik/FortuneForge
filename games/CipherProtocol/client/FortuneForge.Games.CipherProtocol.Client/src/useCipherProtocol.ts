import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createCipherApi } from './api.js'
import { createCipherAudio } from './audio.js'
import { SYMBOLS, type Board, type CipherProtocolProps, type Gadget, type IntelStack, type Outcome, type PresentationEvent, type SpinReply, type StateReply } from './contracts.js'
import { presentEvents } from './timeline.js'
import { EFFECT_ATLASES } from './effects/atlasRegistry.js'
import { eventPresentationPlan, gadgetsAfterPresentationEvent, planPresentationEvents, type EventPresentationPlan, type PresentationMark } from './effects/eventPresentation.js'
import { primeReelTargets, type ReelMotion } from './reels/reelMotion.js'
import { createSpinIntentQueue, type SpinIntentState } from './spinIntent.js'
import { selectRadioWinReaction, type RadioWinReaction as RadioReaction } from './reactions/radioReaction.js'

export const INITIAL_BOARD: Board = [
  ['RADIO', 'GRENADE', 'CASH', 'J'], ['CHARGE', 'K', 'DEVICE', 'Q'], ['DEVICE', 'INTEL', 'A', 'GRENADE'],
  ['CASH', 'RADIO', 'CHARGE', 'TEN'], ['GRENADE', 'CHIP', 'Q', 'DEVICE'],
]
export const INITIAL_GADGETS: Gadget[] = Array.from({ length: 5 }, () => ({ kind: null, charge: 0, elite: false }))
export type Frame = { event: PresentationEvent; committed: boolean; plan?: EventPresentationPlan; mark?: PresentationMark; startedAtMs?: number; countSkipped?: boolean; waitingForContinue?: boolean; winContinued?: boolean }
export type Notice = { title: string; detail: string; kind: 'intro' | 'summary' }
export function useCipherProtocol(props: CipherProtocolProps) {
  const [session, setSession] = useState<StateReply | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'offline' | 'locked'>('loading')
  const [board, setBoard] = useState<Board>(INITIAL_BOARD)
  const [gadgets, setGadgets] = useState<Gadget[]>(INITIAL_GADGETS)
  const [multipliers, setMultipliers] = useState([1, 1, 1, 1, 1])
  const [frame, setFrame] = useState<Frame | null>(null)
  const [intelStacks, setIntelStacks] = useState<IntelStack[]>([])
  const [busy, setBusy] = useState(false)
  const [requesting, setRequesting] = useState(false)
  const [reelMotion, setReelMotion] = useState<ReelMotion | null>(null)
  const reelMotionRef = useRef<ReelMotion | null>(null), reelSerial = useRef(0)
  const [error, setError] = useState<string | null>(null)
  const [wager, setWager] = useState(500)
  const [win, setWin] = useState(0)
  const [bonusRemaining, setBonusRemaining] = useState<number | null>(null)
  const [bonusTotal, setBonusTotal] = useState(0)
  const [banned, setBanned] = useState<string[]>([])
  const [notice, setNotice] = useState<Notice | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const [musicMuted, setMusicMuted] = useState(false)
  const musicMutedRef = useRef(false)
  const [reducedMotion, setReducedMotion] = useState(false)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [spinQueued, setSpinQueued] = useState(false)
  const [radioReaction, setRadioReaction] = useState<RadioReaction | null>(null)
  const reactedSpin = useRef<string | null>(null)
  const frameRef = useRef<Frame | null>(null), skipWin = useRef(false), winGate = useRef<{ release: () => void } | null>(null)
  const winFinished = useRef(false), queuedContinue = useRef(false)
  const busyRef = useRef(false), mounted = useRef(false), reduced = useRef(false)
  const active = useRef<AbortController | null>(null)
  const audio = useMemo(createCipherAudio, [])
  const showFrame = (value: Frame | null) => { frameRef.current = value; setFrame(value) }
  const showReelMotion = (value: ReelMotion | null) => { reelMotionRef.current = value; setReelMotion(value) }
  const api = useMemo(() => props.authenticatedFetch && props.account?.userId && !props.demoMode
    ? createCipherApi(props.authenticatedFetch, props.account.userId) : null, [props.authenticatedFetch, props.account?.userId, props.demoMode])
  const admitRef = useRef<() => Promise<void>>(async () => {})
  const intentState = useRef<SpinIntentState>(null!)
  intentState.current = { accountId: api ? props.account!.userId : null, ready: status === 'ready' && !!session, busy,
    blocked: !!notice || helpOpen, error: !!error,
    enabled: !!session?.enabled, pendingRecovery: !!api?.pending(), bonus: !!session?.state.bonus, reducedMotion }
  const intents = useMemo(() => createSpinIntentQueue({
    read: () => ({ ...intentState.current, ready: mounted.current && intentState.current.ready, busy: busyRef.current, blocked: intentState.current.blocked || document.hidden }),
    start: () => { void admitRef.current() },
    changed: value => { if (mounted.current) setSpinQueued(value) },
  }), [])
  reduced.current = reducedMotion
  useEffect(() => {
    mounted.current = true
    const query = matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReducedMotion(query.matches)
    update(); query.addEventListener('change', update)
    const stopHidden = () => { if (document.hidden) { intents.clear(); setRadioReaction(null); audio.stopPresentation() } else intents.refresh() }
    document.addEventListener('visibilitychange', stopHidden)
    return () => { intents.clear(); mounted.current = false; active.current?.abort(); reelMotionRef.current = null; winGate.current?.release(); query.removeEventListener('change', update); document.removeEventListener('visibilitychange', stopHidden); audio.close() }
  }, [audio, intents])
  useEffect(() => { props.onSpinStateChange?.(busy); return () => props.onSpinStateChange?.(false) }, [busy, props.onSpinStateChange])
  useEffect(() => { audio.setMode(bonusRemaining === null && notice?.kind !== 'summary' ? 'base' : 'bonus') }, [audio, bonusRemaining, notice?.kind])

  const load = useCallback(async () => {
    intents.clear(); setRadioReaction(null); reactedSpin.current = null; active.current?.abort(); winGate.current?.release(); audio.stopPresentation(); const abort = new AbortController(); active.current = abort
    busyRef.current = false; setBusy(false); setRequesting(false); showReelMotion(null)
    setError(null); setNotice(null); setSession(null); setStatus(api ? 'loading' : 'locked')
    setBoard(INITIAL_BOARD); setGadgets(INITIAL_GADGETS); showFrame(null); setIntelStacks([]); setWin(0); setOutcome(null)
    setBonusRemaining(null); setBonusTotal(0); setBanned([])
    if (!api) return
    try {
      const reply = await api.state()
      if (abort.signal.aborted || !mounted.current) return
      setSession(reply); setWager(reply.state.bonus?.wagerCents ?? reply.selectedWagerCents)
      setGadgets(reply.state.bonus?.gadgets ?? INITIAL_GADGETS)
      setBonusRemaining(reply.state.bonus?.remainingSpins ?? null); setBonusTotal(reply.state.bonus?.totalWinCents ?? 0)
      setBanned(reply.state.bonus?.bannedSymbols ?? []); setStatus('ready')
      if (reply.state.bonus) setNotice({ title: 'Operation resumed', detail: `${reply.state.bonus.remainingSpins} bonus spins remain. Your gadget charge and upgrades are intact.`, kind: 'intro' })
    } catch (failure) { if (!abort.signal.aborted && mounted.current) { setStatus('offline'); setError(failure instanceof Error ? failure.message : 'The game service could not be reached.') } }
  }, [api])
  useEffect(() => { void load(); return () => active.current?.abort() }, [load])

  const playReply = async (reply: SpinReply, abort: AbortController) => {
    const result = reply.outcome
    setOutcome(result)
    const motion = reelMotionRef.current
    const landingMotion = motion ? primeReelTargets(motion, result.events, performance.now(), false) : undefined
    if (landingMotion) showReelMotion(landingMotion)
    setRequesting(false)
    if (result.beforeGadgets) setGadgets(result.beforeGadgets)
    const plans = planPresentationEvents(result.events, EFFECT_ATLASES, { gadgets: result.beforeGadgets, wagerCents: result.wagerCents, winningWays: result.winningWays, maxPending: result.events.some(event => event.type === 'max-win'), reelMotion: landingMotion })
    const reaction = selectRadioWinReaction(result.spinId, result.winCents, result.wagerCents)
    if (reaction) {
      const win = result.events.find(event => event.type === 'win-evaluated')
      const plan = win && plans.get(win.sequence)
      if (plan) plan.durationMs = Math.max(plan.durationMs, reaction.durationMs)
    }
    await presentEvents(result.events, {
      begin(event, plan) {
        skipWin.current = false; winFinished.current = false; queuedContinue.current = false
        if (event.type !== 'reels-settled') setBoard(event.beforeBoard)
        showFrame({ event, plan, committed: false, startedAtMs: plan.clockOriginMs ?? performance.now() })
        audio.cue(event, plan)
        if (event.type === 'win-evaluated' && reactedSpin.current !== result.spinId) {
          reactedSpin.current = result.spinId
          if (reaction) { setRadioReaction(reaction); audio.radioReaction(reaction.tier) }
        }
        if (event.type === 'reels-settled' && result.isBonusSpin && session?.state.version === result.receipt.priorStateVersion) setBonusRemaining(current => current === null ? null : Math.max(0, current - 1))
        if (event.type === 'win-evaluated') setWin(0)
      },
      mark(event, mark) {
        if (frameRef.current) showFrame({ ...frameRef.current, mark })
        if (mark.type === 'reel-landed') {
          setBoard(current => current.map((symbols, reel) => reel === mark.reel ? event.afterBoard[reel] : symbols))
          setMultipliers(current => current.map((value, reel) => reel === mark.reel ? event.reelMultipliers[reel] : value))
          setIntelStacks(current => [...current.filter(stack => stack.reel !== mark.reel), ...event.intelStacks.filter(stack => stack.reel === mark.reel)])
        }
        if (mark.type === 'win-credit') setWin(mark.amountCents)
        if (mark.type === 'win-fade') { skipWin.current = false; if (frameRef.current) showFrame({ ...frameRef.current, winContinued: true }) }
      },
      commit(event) {
        setBoard(event.afterBoard); setMultipliers(event.reelMultipliers)
        if (frameRef.current) showFrame({ ...frameRef.current, committed: true })
        setGadgets(current => gadgetsAfterPresentationEvent(current, event))
        skipWin.current = false
        if (event.type === 'symbols-dropped') setIntelStacks([])
        if (event.type === 'reels-settled') setIntelStacks(event.intelStacks)
        if (event.remainingSpins != null) setBonusRemaining(event.remainingSpins)
        if (event.type === 'win-evaluated') setWin(event.amountCents ?? result.winCents)
        if (event.type === 'symbols-removed' && event.message) setBanned(current => [...new Set([...current, ...SYMBOLS.filter(s => new RegExp(`\\b${s}\\b`).test(event.message!))])])
      },
      hold(event, plan) {
        if (plan.win?.banner && !plan.win.banner.manual) { skipWin.current = queuedContinue.current; return Promise.resolve() }
        if (!plan.win?.banner?.manual || abort.signal.aborted) return Promise.resolve()
        if (queuedContinue.current) { if (frameRef.current) showFrame({ ...frameRef.current, winContinued: true }); return Promise.resolve() }
        if (frameRef.current) showFrame({ ...frameRef.current, waitingForContinue: true })
        return new Promise<void>(resolve => {
          const release = () => {
            abort.signal.removeEventListener('abort', release)
            if (winGate.current?.release === release) winGate.current = null
            skipWin.current = false
            if (!abort.signal.aborted && mounted.current && frameRef.current?.event === event) showFrame({ ...frameRef.current, waitingForContinue: false, winContinued: true })
            resolve()
          }
          winGate.current = { release }
          abort.signal.addEventListener('abort', release, { once: true })
        })
      },
      finish(event) { if (event.type === 'reels-settled') showReelMotion(null) },
    }, { signal: abort.signal, fastForward: () => false, reducedMotion: () => reduced.current, skipEvent: () => skipWin.current }, undefined, event => plans.get(event.sequence) ?? eventPresentationPlan(event, EFFECT_ATLASES))
    if (abort.signal.aborted || !mounted.current) return
    setBoard(result.board); setMultipliers(result.reelMultipliers); showFrame(null); setIntelStacks([]); setWin(result.winCents)
    setSession(current => current ? { ...current, state: reply.state, balanceCents: reply.balanceCents, pendingOperation: null } : null)
    setGadgets(reply.state.bonus?.gadgets ?? INITIAL_GADGETS); setBanned(reply.state.bonus?.bannedSymbols ?? [])
    setBonusRemaining(reply.state.bonus?.remainingSpins ?? null); setBonusTotal(reply.state.bonus?.totalWinCents ?? 0)
    if (result.events.some(e => e.type === 'bonus-started')) setNotice({ title: 'Cipher breached', detail: `${reply.state.bonus?.remainingSpins ?? 0} free spins. Charge, Elite upgrades and removed symbols carry through this operation.`, kind: 'intro' })
    else if (!result.events.some(event => event.type === 'max-win') && result.events.some(e => e.type === 'bonus-ended')) {
      const ending = [...result.events].reverse().find(e => e.type === 'bonus-ended' || e.type === 'max-win')
      setBonusTotal(ending?.amountCents ?? result.winCents)
      setNotice({ title: result.events.some(e => e.type === 'max-win') ? 'Maximum extraction' : 'Operation complete', detail: 'All awards are secured. Review the operation total before returning to the next mission.', kind: 'summary' })
      audio.startOutro(ending?.amountCents ?? result.winCents)
    }
  }
  const continueWin = () => {
    if (winGate.current) { audio.dismissWin(); winGate.current.release(); return }
    if (frameRef.current?.plan?.win?.banner) {
      skipWin.current = true
      if (winFinished.current || frameRef.current.committed) { queuedContinue.current = true; audio.dismissWin() }
      else { winFinished.current = true; audio.finishWinCounter(); showFrame({ ...frameRef.current, countSkipped: true }) }
    }
  }
  const completeWinCount = () => { winFinished.current = true; if (frameRef.current?.plan?.win?.banner && !frameRef.current.committed) { skipWin.current = true; audio.finishWinCounter() } }
  const admitSpin = async () => {
    if (busyRef.current || !api || !session || status !== 'ready' || notice || helpOpen || document.hidden || (!session.enabled && !api.pending())) return
    const recovering = !!api.pending()
    audio.unlock(); audio.startSpin(); busyRef.current = true; setBusy(true); setRequesting(true); setRadioReaction(null); setError(null); setWin(0); showFrame(null)
    showReelMotion({ serial: ++reelSerial.current, startedAtMs: performance.now(), source: { board, multipliers, intelStacks }, hurried: false })
    const abort = new AbortController(); active.current = abort
    try {
      const reply = api.pending() ? await api.recover() : await api.spin(session.state.bonus?.wagerCents ?? wager)
      if (!abort.signal.aborted && mounted.current) await playReply(reply, abort)
    } catch (failure) { if (!abort.signal.aborted && mounted.current && active.current === abort) { intents.clear(); setRadioReaction(null); audio.stopPresentation(); showReelMotion(null); setError(failure instanceof Error ? failure.message : 'The spin could not be completed. Recover the same operation.') } }
    finally { if (active.current === abort) { if (recovering) intents.clear(); busyRef.current = false; if (!abort.signal.aborted && mounted.current) { setBusy(false); setRequesting(false) } } }
  }
  admitRef.current = admitSpin
  const spin = useCallback(async () => { intents.request() }, [intents])
  const toggleMusicMuted = useCallback(() => {
    const value = !musicMutedRef.current
    musicMutedRef.current = value; audio.muteMusic(value); setMusicMuted(value)
    void audio.unlock(); audio.ui('ui-click')
  }, [audio])
  useEffect(() => {
    intents.refresh()
    return () => intents.cancelScheduled()
  }, [intents, session, busy, notice, helpOpen, error, status, reducedMotion, spinQueued, props.account?.userId])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.altKey || e.ctrlKey || e.metaKey || (e.target instanceof Element && e.target.closest('input,select,textarea,[contenteditable]:not([contenteditable="false"]),[role="textbox"]'))) return
      if (e.code === 'KeyM' || e.key.toLowerCase() === 'm') { e.preventDefault(); toggleMusicMuted(); return }
      if (e.code !== 'Space' || e.repeat || e.altKey || e.ctrlKey || e.metaKey || (e.target instanceof Element && e.target.closest('button,input,select,textarea,a,[role="dialog"]'))) return
      e.preventDefault(); intents.request()
    }
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key)
  }, [intents, toggleMusicMuted])
  const changeWager = useCallback((amount: number) => { if (!intents.pending && amount !== wager) { setWager(amount); void audio.unlock(); audio.ui('bet-tick') } }, [audio, intents, wager])
  const changeHelp = useCallback((open: boolean) => { if (open !== helpOpen) { if (open) intents.clear(); void audio.unlock(); audio.ui(open ? 'ui-click' : 'ui-close'); setHelpOpen(open) } }, [audio, intents, helpOpen])
  const clearRadioReaction = useCallback(() => setRadioReaction(null), [])
  return {
    session, status, board, gadgets, multipliers, frame, intelStacks, busy, requesting, reelMotion, spinQueued, error, wager, setWager: changeWager, win, bonusRemaining, bonusTotal,
    banned, notice, helpOpen, setHelpOpen: changeHelp, musicMuted, toggleMusicMuted, reducedMotion, outcome, radioReaction, clearRadioReaction, load, spin, continueWin, completeWinCount,
    pending: api?.pending() ?? null,
    dismissNotice: () => { audio.unlock(); audio.dismissWin(); if (notice?.kind === 'intro') audio.ui('bonus-dismiss'); setNotice(null) },
    finishNoticeCount: () => audio.finishWinCounter(),
    pause: () => { intents.clear(); setRadioReaction(null); audio.stopPresentation(); setHelpOpen(true) },
  }
}
export type CipherController = ReturnType<typeof useCipherProtocol>
