import type { PresentationEvent } from './contracts.js'
import { eventPresentationPlan, type EventPresentationPlan, type PresentationMark } from './effects/eventPresentation.js'

export type TimelineControl = { signal: AbortSignal; fastForward: () => boolean; reducedMotion: () => boolean; skipEvent?: () => boolean; now?: () => number }
export type PresentationSink = { begin: (event: PresentationEvent, plan: EventPresentationPlan) => void; mark?: (event: PresentationEvent, mark: PresentationMark) => void; commit: (event: PresentationEvent) => void; hold?: (event: PresentationEvent, plan: EventPresentationPlan) => Promise<void>; finish: (event: PresentationEvent) => void }
export const eventDuration = (event: PresentationEvent) => eventPresentationPlan(event, {}).durationMs
export async function waitForTimeline(ms: number, control: TimelineControl) {
  const now = control.now ?? (() => performance.now()), deadline = now() + ms
  while (now() < deadline && !control.signal.aborted) {
    if (control.fastForward() || control.reducedMotion() || control.skipEvent?.()) return
    const slice = Math.min(40, deadline - now())
    await new Promise<void>(resolve => {
      const done = () => { clearTimeout(timer); control.signal.removeEventListener('abort', done); resolve() }
      const timer = setTimeout(done, slice)
      control.signal.addEventListener('abort', done, { once: true })
    })
  }
}
/** Plays only server-authored snapshots; presentation never evaluates a win or chooses a target. */
export async function presentEvents(events: readonly PresentationEvent[], sink: PresentationSink, control: TimelineControl,
  wait: (ms: number, control: TimelineControl) => Promise<void> = waitForTimeline,
  planEvent: (event: PresentationEvent) => EventPresentationPlan = event => eventPresentationPlan(event, {})) {
  for (const event of events) {
    if (control.signal.aborted) return false
    const plan = planEvent(event)
    const now = control.now ?? (() => performance.now()), origin = plan.clockOriginMs ?? now()
    sink.begin(event, plan)
    const steps = [...plan.marks.map(mark => ({ atMs: mark.atMs, mark })), { atMs: plan.commitMs, mark: null }].sort((a, b) => a.atMs - b.atMs || (a.mark ? -1 : 1))
    let elapsed = 0, heldMs = 0
    for (const step of steps) {
      await wait(Math.max(0, step.atMs - Math.max(elapsed, now() - origin - heldMs)), control)
      if (control.signal.aborted) return false
      elapsed = step.atMs
      if (step.mark) sink.mark?.(event, step.mark)
      else {
        sink.commit(event)
        if (!control.fastForward()) { const holdStart = now(); await sink.hold?.(event, plan); heldMs += now() - holdStart }
      }
      if (control.signal.aborted) return false
    }
    await wait(Math.max(0, plan.durationMs - Math.max(elapsed, now() - origin - heldMs)), control)
    if (control.signal.aborted) return false
    sink.finish(event)
  }
  return true
}
