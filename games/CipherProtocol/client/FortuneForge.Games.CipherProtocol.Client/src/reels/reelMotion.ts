import type { Board, IntelStack, PresentationEvent, SymbolId } from '../contracts.js'

/** Ratios use one row pitch, so the same movement fits every cabinet size. */
export const NORMAL_REEL_MOTION = Object.freeze({
  startStaggerMs: 50,
  windupMs: 320,
  liftRows: .25,
  liftMs: 320 * 2 / 3,
  liftHoldMs: 320 * 2 / 21,
  rowMs: 37,
  paddingRows: 5,
  landingDipRows: .9,
  landingReturnMs: 180,
})

export type ReelSource = { board: Board; multipliers: number[]; intelStacks: IntelStack[] }
export type ReelStop = { reel: number; spliceMs: number; phaseAtSplice: number; targetStartRow: number; contactPhase: number; contactMs: number; endMs: number }
export type ReelMotion = {
  serial: number
  startedAtMs: number
  source: ReelSource
  target?: ReelSource
  stops?: readonly ReelStop[]
  hurried: boolean
}
export type ReelClock = { now: () => number; request: (callback: (now: number) => void) => number; cancel: (id: number) => void }
export const positiveModulo = (value: number, divisor: number) => (value % divisor + divisor) % divisor
const unit = (value: number) => Math.min(1, Math.max(0, value))
const easeOutBack = (value: number) => { const t = unit(value) - 1; return 1 + 3.2 * t ** 3 + 2.2 * t ** 2 }

export function continuousReelPhase(reel: number, elapsedMs: number): number {
  const profile = NORMAL_REEL_MOTION, local = elapsedMs - reel * profile.startStaggerMs
  if (local <= 0) return 0
  const scrollMs = profile.liftMs + profile.liftHoldMs
  const lift = local < profile.liftMs ? -profile.liftRows * (1 - (1 - unit(local / profile.liftMs)) ** 4)
    : local < scrollMs ? -profile.liftRows
      : -profile.liftRows * (1 - unit((local - scrollMs) / (profile.windupMs - scrollMs))) ** 5
  return lift + Math.max(0, local - scrollMs) / profile.rowMs
}

/** Source normal profile: accumulated padding and six slots, with phase carry intact. */
export function planReelStops(replyElapsedMs: number): readonly ReelStop[] {
  const profile = NORMAL_REEL_MOTION
  return Array.from({ length: 5 }, (_, reel) => {
    const spliceMs = Math.max(reel * profile.startStaggerMs + profile.windupMs, Math.max(0, replyElapsedMs) + reel * profile.startStaggerMs)
    const phaseAtSplice = continuousReelPhase(reel, spliceMs)
    const padding = profile.paddingRows * (reel + 1)
    const segmentStart = -7 - padding - Math.round(phaseAtSplice)
    const contactPhase = -.1 - segmentStart
    const contactMs = spliceMs + (contactPhase - phaseAtSplice) * profile.rowMs
    return { reel, spliceMs, phaseAtSplice, targetStartRow: segmentStart + 1, contactPhase, contactMs, endMs: contactMs + profile.landingReturnMs }
  })
}

export function primeReelTargets(motion: ReelMotion, events: readonly PresentationEvent[], repliedAtMs: number, hurried: boolean): ReelMotion {
  const settled = events.find(event => event.type === 'reels-settled')
  if (!settled) throw new Error('The reply does not contain a landed reel board.')
  return { ...motion, target: { board: settled.afterBoard, multipliers: settled.reelMultipliers, intelStacks: settled.intelStacks }, stops: planReelStops(repliedAtMs - motion.startedAtMs), hurried }
}

export function sampleReelMotion(motion: ReelMotion, reel: number, elapsedMs: number, reducedMotion = false) {
  const stop = motion.stops?.[reel], immediate = motion.hurried || reducedMotion
  let phase = continuousReelPhase(reel, elapsedMs)
  if (stop && elapsedMs >= stop.spliceMs) phase = elapsedMs < stop.contactMs
    ? stop.phaseAtSplice + (elapsedMs - stop.spliceMs) / NORMAL_REEL_MOTION.rowMs
    : stop.contactPhase - NORMAL_REEL_MOTION.landingDipRows * easeOutBack((elapsedMs - stop.contactMs) / NORMAL_REEL_MOTION.landingReturnMs)
  if (stop && immediate) phase = stop.contactPhase - NORMAL_REEL_MOTION.landingDipRows
  const complete = !!stop && (immediate || elapsedMs >= stop.endMs)
  const landed = !!stop && (immediate || elapsedMs >= stop.contactMs)
  const whole = Math.floor(phase), fraction = phase - whole
  const spring = stop && landed && !complete ? unit((elapsedMs - stop.contactMs) / NORMAL_REEL_MOTION.landingReturnMs) : 1
  const springKeys = [[0, 1, 1], [.17, 1.12, .86], [.55, .97, 1.04], [1, 1, 1]]
  const nextKey = springKeys.findIndex(key => key[0] >= spring)
  const a = springKeys[Math.max(0, nextKey - 1)], b = springKeys[Math.max(1, nextKey)]
  const t = unit((spring - a[0]) / (b[0] - a[0])), eased = t * t * (3 - 2 * t)
  const scaleX = landed ? a[1] + (b[1] - a[1]) * eased : 1, scaleY = landed ? a[2] + (b[2] - a[2]) * eased : 1
  return {
    phase, fraction, landed, complete, visible: !complete && !immediate,
    rows: Array.from({ length: 6 }, (_, index) => {
      const slot = index - 1, logicalRow = slot - whole
      const targetRow = stop ? logicalRow - stop.targetStartRow : -1
      const isTarget = !!motion.target && !!stop && targetRow >= 0 && targetRow < 4
      const source = isTarget ? motion.target! : motion.source
      const row = isTarget ? targetRow : positiveModulo(logicalRow, 4)
      const symbol = reelSymbol(motion.source.board[reel], logicalRow, motion.target?.board[reel], stop?.targetStartRow)
      return { slot, logicalRow, symbol, ways: source.multipliers[reel], intelAmount: source.intelStacks.find(stack => stack.reel === reel && stack.row === row)?.amount ?? 1, isTarget, scaleX: isTarget ? scaleX : 1, scaleY: isTarget ? scaleY : 1 }
    }),
  }
}

/** Decorative travel recycles known artwork; only a server target can end it. */
export function reelSymbol(source: readonly SymbolId[], logicalRow: number, target?: readonly SymbolId[], targetStartRow?: number): SymbolId {
  if (target && targetStartRow !== undefined && logicalRow >= targetStartRow && logicalRow < targetStartRow + target.length)
    return target[logicalRow - targetStartRow]
  return source[positiveModulo(logicalRow, source.length)]
}

/** The clock retains its original phase through reply arrival and frame stalls. */
export function startReelPlayback(startedAtMs: number, paint: (elapsedMs: number) => boolean, clock: ReelClock) {
  let stopped = false, pending: number | undefined
  const tick = (now: number) => {
    if (stopped) return
    if (paint(Math.max(0, now - startedAtMs))) pending = clock.request(tick)
  }
  tick(clock.now())
  return () => { stopped = true; if (pending !== undefined) clock.cancel(pending) }
}
