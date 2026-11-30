import type { Gadget, Position, PresentationEvent, WinningWay } from '../contracts.js'
import { buildCabinetWinPlan, winPresentationDuration, type CabinetWinPlan } from '../winPresentation.js'
import type { EffectAtlas, EffectId } from './atlasRegistry.js'
import { layeredPlaybackDurationMs } from './framePlayback.js'
import { planReelStops, type ReelMotion } from '../reels/reelMotion.js'

export type EffectRegistry = Readonly<Partial<Record<EffectId, EffectAtlas>>>
export type IntelFlight = { position: Position; paperIndex: number; launchMs: number; arrivalMs: number; charge: number }
export type PresentationMark = { atMs: number; type: 'intel-launched' | 'intel-arrived'; flightIndex: number; reel: number; charge: number } | { atMs: number; type: 'reel-landed'; reel: number } | { atMs: number; type: 'win-credit'; amountCents: number } | { atMs: number; type: 'win-fade' }
export type PresentationContext = { gadgets?: readonly Gadget[]; wagerCents?: number; winningWays?: readonly WinningWay[]; maxPending?: boolean; reelMotion?: ReelMotion; nextEvent?: PresentationEvent }
export const CABINET_TIMING = Object.freeze({ doorOpenMs: 260, doorCloseMs: 380, intelLeadMs: 150, intelFlightMs: 240, intelGapMs: 90, intelReelGapMs: 120, chipLeadMs: 90, waysSplitMs: 450, arrivalJoltMs: 200, upgradeJoltMs: 260, arrivalFlashHoldMs: 40, upgradeFlashHoldMs: 60, flashDecayMs: 220, eliteSweepMs: 288, eliteHeatMs: 150 })
export const LASER_TIMING = Object.freeze({ zapMs: 520, vanishMs: 160, fallMs: 415 })
export type EventPresentationPlan = {
  clockOriginMs?: number
  durationMs: number
  commitMs: number
  motionMs: number
  collectionPulseMs: number
  effectStartMs: number
  launchStaggerMs: number
  projectileTargets: { position: Position; launchMs: number; contactMs: number }[]
  intelFlights: IntelFlight[]
  initialCharge: number
  initialChargeKnown: boolean
  marks: PresentationMark[]
  reelLandings: { reel: number; atMs: number }[]
  win?: CabinetWinPlan
  columns: number[]
  rasters: EffectId[]
}

/** Projects only the gadget fields explicitly supplied by each authoritative event. */
export function gadgetsAfterPresentationEvent(gadgets: readonly Gadget[], event: PresentationEvent): Gadget[] {
  if (event.reel == null) return [...gadgets]
  if (event.type === 'gadget-hidden') return gadgets.map((gadget, reel) => reel === event.reel ? { kind: null, charge: 0, elite: event.elite ?? gadget.elite } : gadget)
  if (['gadget-revealed', 'intel-collected', 'chip-upgraded', 'gadget-activated'].includes(event.type))
    return gadgets.map((gadget, reel) => reel === event.reel ? { kind: event.gadget ?? gadget.kind, charge: event.charge ?? gadget.charge, elite: event.elite ?? gadget.elite } : gadget)
  return [...gadgets]
}

export function planPresentationEvents(events: readonly PresentationEvent[], registry: EffectRegistry, context: PresentationContext): ReadonlyMap<number, EventPresentationPlan> {
  const plans = new Map<number, EventPresentationPlan>()
  let gadgets = context.gadgets
  for (const [index, event] of events.entries()) {
    plans.set(event.sequence, eventPresentationPlan(event, registry, { ...context, gadgets, nextEvent: events[index + 1] }))
    if (gadgets) gadgets = gadgetsAfterPresentationEvent(gadgets, event)
  }
  return plans
}
const sameBoard = (a: PresentationEvent['beforeBoard'], b: PresentationEvent['beforeBoard']) => a.every((reel, index) => reel.every((symbol, row) => symbol === b[index]?.[row]))

/** New Laser replies stage holes before a separate authoritative gravity event. */
export function isStagedLaserRemoval(event: PresentationEvent, next?: PresentationEvent): boolean {
  return event.type === 'symbols-removed' && event.gadget === 'LASER' && next?.type === 'symbols-dropped' && next.gadget === 'LASER' &&
    event.reel === next.reel && !!event.elite === !!next.elite && sameBoard(event.beforeBoard, event.afterBoard) && sameBoard(event.afterBoard, next.beforeBoard)
}

/** Never infer a departing glyph from its symbol class or a changed destination. */
export function gravityHiddenPositions(event: PresentationEvent): Position[] {
  if (event.type !== 'symbols-dropped') return []
  const hidden = new Map<string, Position>()
  for (const drop of event.drops) if (drop.fromRow !== drop.toRow) hidden.set(`${drop.reel}:${drop.fromRow}`, { reel: drop.reel, row: drop.fromRow })
  for (const cell of event.refillPositions) hidden.set(`${cell.reel}:${cell.row}`, cell)
  return [...hidden.values()]
}
export const atlasDurationMs = (registry: EffectRegistry, id: EffectId, fallback = 0) => {
  const atlas = registry[id]
  return atlas ? layeredPlaybackDurationMs(atlas) : fallback
}

/** Hides only server-collected glyphs until the authoritative gravity board replaces them. */
export function departedCollectionPositions(events: readonly PresentationEvent[], current: PresentationEvent, committed: boolean): Position[] {
  const departed = new Map<string, Position>()
  for (const [index, event] of events.entries()) {
    if (event.sequence > current.sequence || event.sequence === current.sequence && !committed) break
    if (event.type === 'symbols-dropped') departed.clear()
    else if (['intel-collected', 'chip-upgraded', 'specials-collected'].includes(event.type) || isStagedLaserRemoval(event, events[index + 1]))
      for (const position of event.positions) departed.set(`${position.reel}:${position.row}`, position)
  }
  return [...departed.values()]
}

/** Owns cosmetic phase boundaries for both the renderer and the server-event queue. */
export function eventPresentationPlan(event: PresentationEvent, registry: EffectRegistry, context: PresentationContext = {}): EventPresentationPlan {
  const initialCharge = event.reel == null ? 0 : context.gadgets?.[event.reel]?.charge ?? 0
  const plan: EventPresentationPlan = { durationMs: 350, commitMs: 200, motionMs: 580, collectionPulseMs: 0, effectStartMs: 0, launchStaggerMs: 0, projectileTargets: [], intelFlights: [], initialCharge, initialChargeKnown: context.gadgets?.length === 5, marks: [], reelLandings: [], columns: [...new Set(event.positions.map(position => position.reel))], rasters: [] }
  const clip = (id: EffectId, fallback: number) => atlasDurationMs(registry, id, fallback)
  const oneShot = (id: EffectId, fallback: number, settle = 180) => {
    const effectDuration = clip(id, fallback)
    plan.rasters = event.positions.length ? [id] : []
    plan.motionMs = effectDuration
    plan.commitMs = effectDuration + 30
    plan.durationMs = plan.commitMs + settle
  }
  switch (event.type) {
    case 'reels-settled': {
      const stops = context.reelMotion?.stops ?? planReelStops(0)
      plan.clockOriginMs = context.reelMotion?.startedAtMs
      plan.reelLandings = stops.map(stop => ({ reel: stop.reel, atMs: stop.contactMs }))
      plan.marks = plan.reelLandings.map(landing => ({ type: 'reel-landed', reel: landing.reel, atMs: landing.atMs }))
      plan.durationMs = Math.max(...stops.map(stop => stop.endMs)); plan.commitMs = plan.durationMs
      break
    }
    case 'gadget-revealed': plan.durationMs = 0; plan.commitMs = 0; break
    case 'gadget-hidden': plan.durationMs = CABINET_TIMING.doorCloseMs + 60; plan.commitMs = CABINET_TIMING.doorCloseMs; break
    case 'gadget-activated':
      plan.rasters = event.reel == null ? [] : event.gadget === 'EMP' ? ['emp-sparks', event.elite ? 'emp-squiggles-elite' : 'emp-squiggles'] : event.gadget === 'LASER' ? ['laser-zap'] : []
      plan.durationMs = Math.max(event.gadget === 'LASER' ? LASER_TIMING.zapMs : 450, ...plan.rasters.map(id => clip(id, 0)))
      plan.commitMs = plan.durationMs
      break
    case 'symbols-dropped':
      if (event.gadget === 'LASER') { plan.motionMs = LASER_TIMING.fallMs; plan.commitMs = plan.motionMs; plan.durationMs = plan.commitMs }
      else { plan.durationMs = 1_050; plan.commitMs = 630 }
      break
    case 'intel-collected': {
      plan.motionMs = CABINET_TIMING.intelFlightMs
      if (event.reel != null && plan.initialChargeKnown) for (const position of event.positions) {
        const amount = event.intelStacks.find(stack => stack.reel === position.reel && stack.row === position.row)?.amount ?? 1
        for (let paperIndex = 0; paperIndex < amount; paperIndex++) {
          const flightIndex = plan.intelFlights.length, launchMs = CABINET_TIMING.intelLeadMs + flightIndex * (plan.motionMs + CABINET_TIMING.intelGapMs)
          const charge = Math.min(event.charge ?? initialCharge, initialCharge + flightIndex + 1)
          plan.intelFlights.push({ position, paperIndex, launchMs, arrivalMs: launchMs + plan.motionMs, charge })
          plan.marks.push({ atMs: launchMs, type: 'intel-launched', flightIndex, reel: event.reel, charge: flightIndex ? plan.intelFlights[flightIndex - 1].charge : initialCharge },
            { atMs: launchMs + plan.motionMs, type: 'intel-arrived', flightIndex, reel: event.reel, charge })
        }
      }
      plan.collectionPulseMs = CABINET_TIMING.intelLeadMs
      plan.commitMs = plan.intelFlights.at(-1)?.arrivalMs ?? (event.positions.length ? CABINET_TIMING.intelLeadMs + plan.motionMs : 0)
      plan.durationMs = plan.commitMs + CABINET_TIMING.intelReelGapMs
      break
    }
    case 'chip-upgraded':
      plan.rasters = event.positions.length ? ['chip-flip', 'chip-upgrade', 'coin-particles', 'coin-orbit'] : []
      plan.motionMs = CABINET_TIMING.intelFlightMs
      plan.collectionPulseMs = Math.max(1_000 + CABINET_TIMING.chipLeadMs, clip('chip-flip', 0), clip('chip-upgrade', 0), clip('coin-particles', 0), clip('coin-orbit', 0))
      plan.commitMs = plan.collectionPulseMs + plan.motionMs
      plan.durationMs = plan.commitMs + 180
      break
    case 'specials-collected':
      plan.rasters = event.positions.some(position => event.beforeBoard[position.reel][position.row] === 'SCATTER') ? ['scatter-smoke'] : []
      plan.commitMs = plan.rasters.length ? clip('scatter-smoke', 433) : 180
      plan.durationMs = plan.commitMs + 100
      break
    case 'wilds-added':
      if (!event.positions.length) { plan.durationMs = 180; plan.commitMs = 0; break }
      if (event.gadget === 'DRONE') {
        plan.motionMs = 620
        plan.launchStaggerMs = 130
        plan.projectileTargets = event.positions.map((position, index) => ({ position, launchMs: index * plan.launchStaggerMs, contactMs: plan.motionMs + index * plan.launchStaggerMs }))
        const lastContact = plan.projectileTargets.at(-1)!.contactMs
        plan.commitMs = lastContact + 80
        plan.durationMs = Math.max(plan.commitMs + 160, lastContact + clip('drone-impact', 600) + 80, clip('drone-actor', 0))
        plan.rasters = ['drone-actor', 'drone-rocket', 'drone-impact']
      } else if (event.gadget === 'EMP') {
        const strike = clip('emp-strike', 600)
        plan.commitMs = strike + 30
        plan.durationMs = Math.max(plan.commitMs, clip('emp-loop', 1_500)) + 220
        plan.rasters = ['emp-strike', 'emp-loop']
      }
      break
    case 'ways-expanded': oneShot('hacker-split', 600, 220); break
    case 'symbols-removed':
      oneShot('laser-removal', 780, 250)
      plan.effectStartMs = 350; plan.commitMs += plan.effectStartMs; plan.durationMs += plan.effectStartMs
      if (isStagedLaserRemoval(event, context.nextEvent)) {
        plan.motionMs = LASER_TIMING.vanishMs
        // The glyph can vanish quickly while its complete authored overlay finishes.
        plan.durationMs = plan.commitMs
      }
      break
    case 'wilds-copied': oneShot('decoy-copy', 600, 220); break
    case 'win-evaluated':
      plan.commitMs = 0
      plan.rasters = event.positions.length && event.amountCents ? ['win-cell', 'win-column'] : []
      if (event.amountCents && event.positions.some(position => event.afterBoard[position.reel][position.row] === 'WILD')) plan.rasters.push('wild-explosion', 'wild-burst')
      if (event.amountCents && event.positions.some(position => event.afterBoard[position.reel][position.row] === 'CHARGE')) plan.rasters.push('bomb-smoke')
      plan.commitMs = event.amountCents ? Math.max(1_100, ...plan.rasters.map(id => clip(id, 0))) : 0
      plan.durationMs = event.amountCents ? plan.commitMs + 700 : 300
      break
    case 'bonus-started': case 'bonus-ended': case 'max-win':
      plan.commitMs = 0; plan.durationMs = 1_200; break
    case 'bonus-retriggered': plan.durationMs = 1_210; plan.commitMs = 650; break
  }
  plan.win = buildCabinetWinPlan(event, context)
  if (plan.win) {
    const banner = plan.win.banner
    plan.commitMs = banner ? banner.atMs + banner.countUpMs : Math.max(1_100, plan.win.waysMs)
    plan.durationMs = Math.max(plan.commitMs, winPresentationDuration(plan.win) - (banner?.manual ? banner.holdMs : 0))
    if (banner && !banner.manual) plan.marks.push({ atMs: plan.commitMs + banner.holdMs, type: 'win-fade' })
    if (event.type === 'win-evaluated') {
      let credited = 0
      for (const group of plan.win.wayGroups) {
        credited = Math.min(event.amountCents ?? 0, credited + group.amountCents)
        plan.marks.push({ atMs: group.atMs, type: 'win-credit', amountCents: credited })
      }
    }
  }
  return plan
}
