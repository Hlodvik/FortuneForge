import type { PresentationEvent } from '../contracts.js'
import { CABINET_TIMING, type EventPresentationPlan } from '../effects/eventPresentation.js'
import type { CabinetWinPlan } from '../winPresentation.js'
import type { AudioStep, AudioTag, CabinetSound } from './types.js'

export type AudioPresentationPlan = EventPresentationPlan & {
  win?: CabinetWinPlan
  reelLandings?: readonly { reel: number; atMs: number }[]
}

/** Scores only presentation of server events; it never chooses an outcome. */
export function cabinetAudioScore(event: PresentationEvent, plan: AudioPresentationPlan): AudioStep[] {
  const score: AudioStep[] = []
  const sound = (atMs: number, name: CabinetSound, durationMs?: number, reel = event.reel ?? undefined, tag: AudioTag = 'event', strength = 1) => {
    if (Number.isFinite(atMs) && atMs >= 0) score.push({ atMs, tag, kind: 'sound', cue: { sound: name, durationMs, reel, strength } })
  }
  switch (event.type) {
    case 'reels-settled': {
      const landings = plan.reelLandings?.length ? plan.reelLandings : [{ reel: -1, atMs: plan.commitMs }]
      let scatterHits = 0
      for (const landing of landings) {
        const reel = landing.reel >= 0 ? landing.reel : undefined
        const symbols = reel == null ? [] : event.afterBoard[reel] ?? []
        const scatters = symbols.filter(symbol => symbol === 'SCATTER').length
        if (scatters) {
          scatterHits += scatters
          score.push({ atMs: landing.atMs, tag: 'event', kind: 'sound', cue: { sound: 'scatter-land', variant: Math.min(5, scatterHits), reel } })
        } else sound(landing.atMs, symbols.includes('CHIP') ? 'chip-land' : symbols.includes('INTEL') ? 'paper-land' : 'reel-land', undefined, reel)
      }
      break
    }
    case 'intel-collected':
      for (const [index, flight] of plan.intelFlights.entries()) {
        sound(flight.launchMs, 'paper-flick', undefined, flight.position.reel)
        sound(flight.arrivalMs, 'paper-land', undefined, event.reel ?? flight.position.reel)
        if (index === 0 && plan.initialChargeKnown && plan.initialCharge === 0) sound(flight.arrivalMs, 'gadget-reveal')
        const previousCharge = index ? plan.intelFlights[index - 1].charge : plan.initialCharge
        if (flight.charge > previousCharge) sound(flight.arrivalMs, 'shutter-open', CABINET_TIMING.doorOpenMs)
      }
      break
    case 'chip-upgraded':
      if (event.positions.length) {
        sound(0, 'chip-win')
        sound(plan.collectionPulseMs, 'paper-flick')
        sound(plan.commitMs, 'chip-land')
        sound(plan.commitMs, 'upgrade-stamp')
      }
      break
    case 'gadget-hidden':
      if (plan.initialChargeKnown && plan.initialCharge > 0) sound(0, 'shutter-close', CABINET_TIMING.doorCloseMs)
      break
    case 'gadget-activated':
      if (event.gadget === 'DRONE') sound(0, 'drone-rotor')
      else if (event.gadget === 'HACKER') sound(0, 'hacker-code')
      break
    case 'wilds-added':
      if (event.gadget === 'DRONE' && plan.projectileTargets.length) {
        for (const target of plan.projectileTargets) {
          sound(target.launchMs, 'rocket-whoosh', target.contactMs - target.launchMs, event.reel ?? undefined)
          sound(target.contactMs, 'rocket-impact', undefined, target.position.reel)
        }
      } else if (event.gadget === 'EMP' && event.positions.length) sound(plan.effectStartMs, 'emp-strike', plan.motionMs)
      break
    case 'symbols-removed':
      if (event.positions.length) sound(plan.effectStartMs, 'laser-zap')
      break
    case 'wilds-copied':
      if (event.positions.length) sound(plan.effectStartMs, 'split')
      break
    case 'symbols-dropped':
      if (event.drops.length || event.refillPositions.length) {
        sound(0, 'tumble')
      }
      break
    case 'win-evaluated': case 'max-win':
      if ((event.amountCents ?? 0) <= 0) break
      if (plan.win) {
        for (const group of plan.win.wayGroups) if (group.amountCents > 0) sound(group.atMs, 'way-pay')
        const banner = plan.win.banner
        if (banner) {
          score.push({ atMs: banner.atMs, tag: 'win', kind: 'duck', active: true })
          score.push({ atMs: banner.atMs, tag: 'counter', kind: 'sound', cue: { sound: 'win-count', durationMs: banner.countUpMs, loop: true, releaseMs: 200 } })
          score.push({ atMs: banner.atMs + 500, tag: 'music', kind: 'sound', cue: { sound: 'win-music', durationMs: banner.manual ? undefined : Math.max(0, banner.countUpMs - 500), loop: true, releaseMs: 300 } })
          for (const tier of banner.tiers) sound(tier.atMs, `tier-${tier.tier}`, undefined, undefined, 'win')
          sound(banner.atMs + banner.countUpMs, 'win-end', undefined, undefined, 'win')
          score.push({ atMs: banner.atMs + banner.countUpMs, tag: 'counter', kind: 'counter-done' })
          if (!banner.manual) {
            sound(banner.atMs + banner.countUpMs, 'win-music-end', undefined, undefined, 'music-tail')
            score.push({ atMs: banner.atMs + banner.countUpMs, tag: 'win', kind: 'duck', active: false })
          }
        }
      } else if (event.type === 'win-evaluated' && event.positions.length) sound(0, 'way-pay')
      break
    case 'bonus-started': sound(0, 'bonus-trigger'); break
    case 'bonus-retriggered': sound(0, 'bonus-award'); break
    // The ordinary summary owns its transition/count; its exit sound belongs
    // to dismissal, not this authoritative bookkeeping event.
    // A model reveal, empty collection/bookkeeping and zero win has no
    // fallback beep. First-paper arrival owns the audible gadget reveal.
  }
  return score.sort((a, b) => a.atMs - b.atMs)
}

/** A delayed browser unlock must not move future contacts off the visual clock. */
export function retimeAudioScore(score: readonly AudioStep[], elapsedMs: number): AudioStep[] {
  if (!(elapsedMs > 0)) return [...score]
  const result: AudioStep[] = []
  let currentDuck: Extract<AudioStep, { kind: 'duck' }> | undefined
  for (const step of score) {
    if (step.atMs >= elapsedMs) { result.push({ ...step, atMs: step.atMs - elapsedMs }); continue }
    if (step.kind === 'duck') { currentDuck = step; continue }
    if (step.kind === 'counter-done') { result.push({ ...step, atMs: 0 }); continue }
    const continuous = step.cue.loop || ['drone-rotor', 'rocket-whoosh', 'win-count', 'win-music', 'outro-count'].includes(step.cue.sound)
    const remaining = (step.cue.durationMs ?? 0) - (elapsedMs - step.atMs)
    if (continuous && (step.cue.loop && step.cue.durationMs == null || remaining > 0))
      result.push({ ...step, atMs: 0, cue: { ...step.cue, durationMs: step.cue.durationMs == null ? undefined : remaining, offsetMs: (step.cue.offsetMs ?? 0) + elapsedMs - step.atMs } })
  }
  if (currentDuck) result.unshift({ ...currentDuck, atMs: 0 })
  return result.sort((a, b) => a.atMs - b.atMs)
}
