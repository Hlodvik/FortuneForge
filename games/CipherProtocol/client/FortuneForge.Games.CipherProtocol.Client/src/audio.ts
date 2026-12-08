import type { PresentationEvent } from './contracts.js'
import { cabinetAudioScore, retimeAudioScore, type AudioPresentationPlan } from './audio/eventScore.js'
import { CabinetAudioScheduler } from './audio/scheduler.js'
import { createReferenceAudioRuntime } from './audio/referenceVoiceBank.js'
import type { AudioStep, AudioTimers, CabinetSound, CipherSoundRuntime } from './audio/types.js'
import { TOTAL_WIN_TIMING, type WinTier } from './winPresentation.js'
import { RADIO_REACTION_MS, type RadioWinTier } from './reactions/radioReaction.js'
export { CIPHER_SOUNDS } from './audio/types.js'
export { createWebAudioRuntime as createProceduralCipherAudioRuntime } from './audio/voiceBank.js'
export type { CabinetSound as CipherSound } from './audio/types.js'

export type CipherAudioOptions = {
  createRuntime?: () => CipherSoundRuntime
  timers?: AudioTimers
  now?: () => number
  visibility?: Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'> | null
}

/** Owns cabinet cue timing, mix lifecycle and cancellation for this game. */
export function createCipherAudio(options: CipherAudioOptions = {}) {
  let runtime: CipherSoundRuntime | undefined, muted = false, musicMuted = false, closed = false, generation = 0
  let mode: 'base' | 'bonus' = 'base', musicWanted = false, activeTier: WinTier | undefined, lastTier: WinTier | undefined
  let counterComplete = false, activeCounter: 'win' | 'outro' | undefined
  let manualWin = false
  let musicReleased = true, outroActive = false, winStarted = false
  let unlocking: Promise<void> | undefined
  let reactionGeneration = 0
  const visibility = options.visibility === undefined ? typeof document === 'undefined' ? null : document : options.visibility
  const audible = () => !closed && !muted && !visibility?.hidden && !!runtime?.isRunning()
  const now = options.now ?? (() => performance.now())
  const playStep = (step: AudioStep) => {
    if (!audible()) return
    if (step.kind === 'counter-done') {
      counterComplete = true; scheduler.cancel(['counter'], 200)
      if (activeCounter === 'win' && !manualWin) { scheduler.cancel(['music'], 300); musicReleased = true }
      return
    }
    if (step.kind === 'duck') {
      if (step.active) winStarted = true
      runtime!.duck(step.active)
      if (!step.active) counterComplete = true
      return
    }
    if (musicMuted && (step.tag === 'music' || step.cue.sound === 'win-music' || step.cue.sound === 'win-music-end')) return
    if (step.cue.sound.startsWith('tier-')) lastTier = step.cue.sound.slice(5) as WinTier
    return runtime!.play(step.cue)
  }
  const scheduler = new CabinetAudioScheduler(playStep, options.timers)
  const cancelReaction = () => { reactionGeneration++; scheduler.cancel(['reaction']) }
  const stopPresentation = () => {
    generation++; musicWanted = false; activeTier = undefined; lastTier = undefined; activeCounter = undefined; manualWin = false; musicReleased = true; outroActive = false; winStarted = false; counterComplete = false
    scheduler.cancel(); runtime?.duck(false); runtime?.stopMusic()
  }
  const startMusic = () => { if (musicWanted && !musicMuted && audible()) runtime!.setMode(mode) }
  const prepare = () => { if (!muted && !visibility?.hidden) { musicWanted = true; startMusic() } }
  const whenReady = (action: (elapsedMs: number) => void) => {
    if (closed || muted || visibility?.hidden || !runtime) return
    if (runtime.isRunning()) { action(0); return }
    const requestGeneration = generation, requestRuntime = runtime
    const requestedAt = now()
    void unlocking?.then(() => {
      if (generation === requestGeneration && runtime === requestRuntime && audible()) action(Math.max(0, now() - requestedAt))
    })
  }
  const soundNow = (sound: CabinetSound, tag: 'win' | 'event' = 'event') => scheduler.schedule([{ atMs: 0, tag: sound === 'win-music-end' ? 'music-tail' : tag, kind: 'sound', cue: { sound } }])
  const releaseWinMusic = (playEnd: boolean) => {
    if (musicReleased) return
    scheduler.cancel(['music'], 300); musicReleased = true
    if (playEnd && winStarted && activeCounter === 'win' && audible()) soundNow('win-music-end', 'win')
    runtime?.duck(false)
  }
  const onVisibility = () => { if (visibility?.hidden) stopPresentation() }
  let visibilityBound = false
  const bindVisibility = () => {
    if (!visibilityBound && visibility) { visibility.addEventListener('visibilitychange', onVisibility); visibilityBound = true }
  }

  return {
    unlock() {
      // React StrictMode reuses memoized handles after effect cleanup. Only a
      // new explicit user unlock can reopen; old resume promises stay stale.
      if (closed) { closed = false; generation++ }
      bindVisibility()
      try { runtime ??= (options.createRuntime ?? createReferenceAudioRuntime)() } catch { return Promise.resolve() }
      musicWanted = true
      const unlockedGeneration = generation
      unlocking = runtime.resume().then(() => {
        if (generation === unlockedGeneration) startMusic()
      }).catch(() => {})
      return unlocking
    },
    mute(value: boolean) {
      muted = value
      if (value) stopPresentation()
    },
    /** Music is independent of event sounds, counters and field-radio speech. */
    muteMusic(value: boolean) {
      musicMuted = value
      if (value) { scheduler.cancel(['music', 'music-tail']); runtime?.stopMusic() }
      else startMusic()
    },
    setMode(next: 'base' | 'bonus') { mode = next; if (!closed) startMusic() },
    startSpin() {
      if (closed) return
      cancelReaction()
      generation++; scheduler.transition(); activeTier = undefined; lastTier = undefined; activeCounter = undefined; manualWin = false; musicReleased = true; outroActive = false; winStarted = false; counterComplete = false
      runtime?.duck(false)
      whenReady(() => { prepare(); soundNow('spin-press') })
    },
    cue(event: PresentationEvent, plan: AudioPresentationPlan) {
      if (closed) return
      generation++; scheduler.transition(); runtime?.duck(false); activeTier = plan.win?.banner?.tier; lastTier = undefined; activeCounter = activeTier ? 'win' : undefined; manualWin = plan.win?.banner?.manual ?? false; musicReleased = !activeTier; outroActive = false; winStarted = false; counterComplete = false
      const score = cabinetAudioScore(event, plan)
      const originElapsed = plan.clockOriginMs === undefined ? 0 : Math.max(0, now() - plan.clockOriginMs)
      whenReady(elapsed => { prepare(); scheduler.schedule(retimeAudioScore(score, originElapsed + elapsed)) })
    },
    startOutro(amountCents?: number) {
      if (closed) return
      generation++; scheduler.transition(); activeTier = undefined; lastTier = undefined; activeCounter = 'outro'; manualWin = false; musicReleased = true; outroActive = true; winStarted = false; counterComplete = false
      const endMs = TOTAL_WIN_TIMING.leadMs + TOTAL_WIN_TIMING.countMs
      whenReady(elapsed => { prepare(); scheduler.schedule(retimeAudioScore([
        { atMs: 0, tag: 'win', kind: 'sound', cue: { sound: 'transition' } },
        ...(amountCents === 0 ? [] : [
        { atMs: 0, tag: 'counter', kind: 'sound', cue: { sound: 'outro-count', durationMs: endMs, loop: true, releaseMs: 200 } },
        { atMs: endMs, tag: 'win', kind: 'sound', cue: { sound: 'outro-end' } },
        { atMs: endMs, tag: 'counter', kind: 'counter-done' },
        ] as AudioStep[]),
      ], elapsed)) })
      if (amountCents === 0) { activeCounter = undefined; counterComplete = true }
    },
    finishWinCounter() {
      cancelReaction()
      if (!activeCounter || counterComplete) return
      generation++
      if (activeCounter === 'win' && !winStarted) {
        scheduler.cancel(['counter', 'win', 'music', 'music-tail']); musicReleased = true; counterComplete = true
        return
      }
      scheduler.cancel(['counter', 'win', 'music-tail'], 200)
      if (audible()) {
        if (activeCounter === 'win' && activeTier && lastTier !== activeTier) soundNow(`tier-${activeTier}`, 'win')
        soundNow(activeCounter === 'outro' ? 'outro-end' : 'win-end', 'win')
      }
      if (!manualWin && activeCounter === 'win') releaseWinMusic(true)
      counterComplete = true
    },
    dismissWin() {
      cancelReaction()
      const playMusicEnd = winStarted && !musicReleased && activeCounter === 'win'
      generation++; scheduler.cancel(['counter'], 200); releaseWinMusic(false); scheduler.transition()
      if (playMusicEnd && audible()) soundNow('win-music-end', 'win')
      if (outroActive && audible()) soundNow('bonus-trigger', 'win')
      runtime?.duck(false); activeTier = undefined; activeCounter = undefined; manualWin = false; outroActive = false; counterComplete = true
    },
    /** Interface feedback does not interrupt the current event or its music. */
    ui(sound: CabinetSound) { whenReady(() => soundNow(sound)) },
    /** Original field-radio speech layers over the current win without changing its mix. */
    radioReaction(tier: RadioWinTier) {
      cancelReaction()
      const requestedReaction = reactionGeneration
      whenReady(elapsedMs => {
        if (requestedReaction !== reactionGeneration || elapsedMs >= RADIO_REACTION_MS) return
        scheduler.schedule([{ atMs: 0, tag: 'reaction', kind: 'sound', cue: { sound: `radio-${tier}`, offsetMs: elapsedMs } }])
      })
    },
    /** Solo audition without generating a game event/outcome. */
    playSound(sound: CabinetSound) {
      if (!closed) {
        generation++; scheduler.cancel(); activeCounter = undefined; activeTier = undefined; musicWanted = false; musicReleased = true; outroActive = false
        runtime?.duck(false); runtime?.stopMusic()
        whenReady(() => {
        scheduler.schedule([{ atMs: 0, tag: 'event', kind: 'sound', cue: { sound, durationMs: ['anticipation', 'win-count', 'win-music', 'outro-count'].includes(sound) ? 1_200 : undefined } }])
        })
      }
    },
    stopPresentation,
    close() {
      if (closed) return
      stopPresentation(); closed = true
      visibility?.removeEventListener('visibilitychange', onVisibility)
      visibilityBound = false
      runtime?.close(); runtime = undefined
    },
  }
}
