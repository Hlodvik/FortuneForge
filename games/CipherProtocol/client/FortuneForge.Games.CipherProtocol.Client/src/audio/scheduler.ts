import type { AudioStep, AudioTag, AudioTimers, SoundStop } from './types.js'

const browserTimers: AudioTimers = {
  setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: handle => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
}

/** Cancels delayed starts as well as voices that have already begun. */
export class CabinetAudioScheduler {
  private pending = new Map<object, { handle: unknown; tag: AudioTag }>()
  private voices = new Map<SoundStop, AudioTag>()
  private generation = 0

  constructor(private readonly play: (step: AudioStep) => SoundStop | void, private readonly timers: AudioTimers = browserTimers) {}

  schedule(steps: readonly AudioStep[]) {
    const generation = this.generation
    for (const step of steps) {
      if (!Number.isFinite(step.atMs) || step.atMs < 0) continue
      const token = {}
      const start = () => {
        if (!this.pending.delete(token) || generation !== this.generation) return
        const stop = this.play(step)
        if (stop) { this.voices.set(stop, step.tag); stop.onEnded?.(() => this.voices.delete(stop)) }
      }
      this.pending.set(token, { handle: undefined, tag: step.tag })
      if (step.atMs === 0) start()
      else {
        const handle = this.timers.setTimeout(start, step.atMs)
        const pending = this.pending.get(token)
        if (pending) pending.handle = handle
      }
    }
  }

  /** Ordinary event changes retain only already-started recorded one-shot tails. */
  transition() {
    this.generation++
    for (const pending of this.pending.values()) this.timers.clearTimeout(pending.handle)
    this.pending.clear()
    for (const [stop] of this.voices) if (!stop.preserveOnTransition) {
      try { stop() } catch { /* Voice already ended. */ }
      this.voices.delete(stop)
    }
  }

  cancel(tags?: readonly AudioTag[], releaseMs = 0) {
    if (!tags) this.generation++
    const selected = (tag: AudioTag) => !tags || tags.includes(tag)
    for (const [token, pending] of this.pending) if (selected(pending.tag)) {
      this.timers.clearTimeout(pending.handle)
      this.pending.delete(token)
    }
    for (const [stop, tag] of this.voices) if (selected(tag)) {
      if (releaseMs > 0 && stop.fadeOut) { stop.fadeOut(releaseMs); continue }
      try { stop() } catch { /* A finished Web Audio voice may already be stopped. */ }
      this.voices.delete(stop)
    }
  }
}
