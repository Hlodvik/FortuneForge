import type { CabinetSound, CipherSoundRuntime, SoundCue, SoundStop } from './types.js'

export type ReferenceBinding = { clips: readonly string[]; gain?: number; loop?: boolean; releaseMs?: number; restart?: boolean; debounceMs?: number }
export type ReferenceAssetPack = {
  clips: Readonly<Record<string, { url: string }>>
  roles: Readonly<Partial<Record<CabinetSound, ReferenceBinding>>>
  music: { base: string; bonus: string; gain: number; crossfadeMs: number; duckMs: number }
  mix: { masterGain: number; effectsGain: number; musicGain: number }
  loadEncoded(id: string): Promise<ArrayBuffer | undefined>
}
export type ReferenceRuntimeOptions = { context?: AudioContext; loadPack?: () => Promise<ReferenceAssetPack> }

const defaultPack = () => import('./referenceAssets.js').then(module => module.REFERENCE_AUDIO_PACK)
export const warmReferenceAudio = () => import('./referenceAssets.js').then(module => module.preloadReferenceAudio()).catch(() => {})
const diagnosticStates = new Set<{ decoded: number; failed: number; pending: number }>()
export const referenceAudioDiagnostics = () => [...diagnosticStates].reduce<{ contexts: number; decoded: number; failed: number; pending: number }>((total, state) => ({ contexts: total.contexts + 1, decoded: total.decoded + state.decoded, failed: total.failed + state.failed, pending: total.pending + state.pending }), { contexts: 0, decoded: 0, failed: 0, pending: 0 })

/** One context, lazy decoded recordings, and source-clock offsets for delayed loads. */
export function createReferenceAudioRuntime(options: ReferenceRuntimeOptions = {}): CipherSoundRuntime {
  const context = options.context ?? new AudioContext()
  const output = context.createGain(), effects = context.createGain(), musicBus = context.createGain()
  output.gain.value = 0; effects.gain.value = 1; musicBus.gain.value = 0
  effects.connect(output); musicBus.connect(output); output.connect(context.destination)
  const decoded = new Map<string, Promise<AudioBuffer | undefined>>()
  const voices = new Set<SoundStop>(), musicVoices = new Set<SoundStop>(), roleVoices = new Map<CabinetSound, SoundStop>()
  const lastPlayed = new Map<CabinetSound, number>()
  const diagnostics = { decoded: 0, failed: 0, pending: 0 }; diagnosticStates.add(diagnostics)
  let pack: ReferenceAssetPack | undefined, loading: Promise<void> | undefined, closed = false, ducked = false
  let musicGeneration = 0, musicMode: 'base' | 'bonus' | undefined, activeMode: 'base' | 'bonus' | undefined
  let bed: Voice | undefined, pendingBed: Voice | undefined
  type Voice = { stop: SoundStop; fadeOut(ms: number): void }
  const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
  const ramp = (parameter: AudioParam, value: number, durationMs: number) => {
    const now = context.currentTime
    parameter.cancelScheduledValues(now); parameter.setValueAtTime(parameter.value, now)
    parameter.linearRampToValueAtTime(value, now + durationMs / 1_000)
  }
  function decode(id: string): Promise<AudioBuffer | undefined> {
    let promise = decoded.get(id)
    if (!promise) {
      diagnostics.pending++
      promise = (async () => {
        const encoded = await pack?.loadEncoded(id)
        if (!encoded || closed) return undefined
        try { return await context.decodeAudioData(encoded.slice(0)) } catch { return undefined }
      })().catch(() => undefined).then(buffer => {
        diagnostics.pending--
        if (buffer) diagnostics.decoded++
        else { diagnostics.failed++; if (decoded.get(id) === promise) decoded.delete(id) }
        return buffer
      })
      decoded.set(id, promise)
    }
    return promise
  }
  function recorded(id: string, settings: { gain: number; loop: boolean; offsetMs?: number; durationMs?: number; releaseMs?: number; music?: boolean; onStart?: (gain: GainNode) => void; onStop?: () => void }): Voice {
    const requestedAt = context.currentTime
    let source: AudioBufferSourceNode | undefined, level: GainNode | undefined, stopped = false
    const ended = new Set<() => void>()
    const stop: SoundStop = () => {
      if (stopped) return
      stopped = true
      stop.preserveOnTransition = false
      if (source) { source.onended = null; try { source.stop() } catch { /* Already ended. */ } source.disconnect() }
      level?.disconnect(); voices.delete(stop); musicVoices.delete(stop)
      settings.onStop?.(); for (const listener of ended) listener(); ended.clear()
    }
    stop.preserveOnTransition = false
    stop.onEnded = listener => { if (stopped) listener(); else ended.add(listener) }
    const fadeOut = (durationMs: number) => {
      if (stopped) return
      if (!source || !level || durationMs <= 0) { stop(); return }
      stop.preserveOnTransition = true
      ramp(level.gain, 0, durationMs)
      try { source.stop(context.currentTime + durationMs / 1_000) } catch { stop() }
    }
    stop.fadeOut = fadeOut
    voices.add(stop); if (settings.music) musicVoices.add(stop)
    void decode(id).then(buffer => {
      if (stopped || closed || !buffer || context.state !== 'running') { stop(); return }
      const now = context.currentTime, elapsed = Math.max(0, now - requestedAt)
      const window = settings.loop && settings.durationMs !== undefined ? settings.durationMs / 1_000 : undefined
      const offset = Math.max(0, settings.offsetMs ?? 0) / 1_000 + elapsed
      if (buffer.duration <= 0 || window !== undefined && elapsed >= window || !settings.loop && offset >= buffer.duration) { stop(); return }
      source = context.createBufferSource(); source.buffer = buffer; source.loop = settings.loop
      level = context.createGain(); level.gain.value = settings.gain
      source.connect(level); level.connect(settings.music ? musicBus : effects)
      source.onended = stop
      source.start(now, settings.loop ? offset % buffer.duration : offset)
      stop.preserveOnTransition = !settings.loop && !settings.music
      if (window !== undefined) {
        const end = requestedAt + window, release = Math.max(0, settings.releaseMs ?? 0) / 1_000
        level.gain.setValueAtTime(settings.gain, end); level.gain.linearRampToValueAtTime(0, end + release)
        source.stop(end + release)
      }
      settings.onStart?.(level)
    }).catch(stop)
    return { stop, fadeOut }
  }
  function stopMusic() {
    musicGeneration++; musicMode = undefined; activeMode = undefined
    for (const stop of [...musicVoices]) stop()
    bed = undefined; pendingBed = undefined
  }
  function setMode(next: 'base' | 'bonus') {
    if (closed || !pack || context.state !== 'running' || musicMode === next && (bed || pendingBed)) return
    if (bed && activeMode === next) {
      musicGeneration++; pendingBed?.stop(); pendingBed = undefined; musicMode = next
      ramp(musicBus.gain, ducked ? 0 : pack.music.gain * pack.mix.musicGain, pack.music.duckMs)
      return
    }
    const generation = ++musicGeneration, previous = bed
    pendingBed?.stop(); musicMode = next
    let incoming: Voice
    incoming = recorded(pack.music[next], { gain: 0, loop: true, music: true, onStop() {
      if (pendingBed === incoming) pendingBed = undefined
      if (bed === incoming) { bed = undefined; activeMode = undefined }
      if (!pendingBed) musicMode = activeMode
    }, onStart(level) {
      if (closed || generation !== musicGeneration) { incoming.stop(); return }
      bed = incoming; activeMode = next; pendingBed = undefined
      ramp(level.gain, 1, pack!.music.crossfadeMs)
      previous?.fadeOut(pack!.music.crossfadeMs)
    } })
    pendingBed = incoming
    ramp(musicBus.gain, ducked ? 0 : pack.music.gain * pack.mix.musicGain, pack.music.duckMs)
  }
  return {
    resume() {
      if (closed) return Promise.resolve()
      const resumed = context.resume()
      return loading ??= Promise.all([resumed, (options.loadPack ?? defaultPack)()]).then(([, loaded]) => {
        if (!closed) { pack = loaded; output.gain.value = loaded.mix.masterGain; effects.gain.value = loaded.mix.effectsGain; ramp(musicBus.gain, ducked ? 0 : loaded.music.gain * loaded.mix.musicGain, loaded.music.duckMs) }
      }).catch(() => {}).finally(() => { loading = undefined })
    },
    isRunning: () => !closed && !!pack && context.state === 'running',
    play(cue: SoundCue): SoundStop {
      const binding = pack?.roles[cue.sound]
      if (closed || !binding?.clips.length || context.state !== 'running') return () => {}
      const now = context.currentTime, previous = lastPlayed.get(cue.sound)
      if (previous !== undefined && (now - previous) * 1_000 < (binding.debounceMs ?? 0)) return () => {}
      lastPlayed.set(cue.sound, now)
      if (binding.restart) roleVoices.get(cue.sound)?.()
      const variant = clamp(Math.floor(cue.variant ?? 1) - 1, 0, binding.clips.length - 1)
      const voice = recorded(binding.clips[variant % binding.clips.length], {
        gain: clamp(cue.strength ?? 1, 0, 1.5) * (binding.gain ?? 1), loop: cue.loop ?? binding.loop ?? false,
        durationMs: cue.durationMs, offsetMs: cue.offsetMs, releaseMs: cue.releaseMs ?? binding.releaseMs,
      })
      roleVoices.set(cue.sound, voice.stop)
      return voice.stop
    },
    setMode,
    duck(active) { ducked = active; if (pack && !closed) ramp(musicBus.gain, active ? 0 : pack.music.gain * pack.mix.musicGain, pack.music.duckMs) },
    stopMusic,
    close() {
      if (closed) return
      closed = true; stopMusic()
      for (const stop of [...voices]) stop()
      decoded.clear(); roleVoices.clear(); lastPlayed.clear(); output.disconnect(); effects.disconnect(); musicBus.disconnect()
      diagnosticStates.delete(diagnostics)
      void context.close().catch(() => {})
    },
  }
}
