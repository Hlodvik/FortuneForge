import type { CabinetSound, CipherSoundRuntime, SoundCue } from './types.js'
import { CABINET_TIMING } from '../effects/eventPresentation.js'

type Envelope = { gain: number; attack?: number; release?: number }
type Tone = Envelope & { frequency: number; endFrequency?: number; type?: OscillatorType; delay?: number; duration?: number }
type Noise = Envelope & { frequency: number; endFrequency?: number; filter?: BiquadFilterType; q?: number; delay?: number; duration?: number; pulse?: number }
const floor = .00001
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))

/** Original foley built from oscillators and fresh cosmetic noise; no recordings. */
export function createWebAudioRuntime(context: AudioContext = new AudioContext()): CipherSoundRuntime {
  const output = context.createGain(), effects = context.createGain(), music = context.createGain()
  const limiter = context.createDynamicsCompressor()
  output.gain.value = .7; effects.gain.value = .6; music.gain.value = .11
  limiter.threshold.value = -15; limiter.knee.value = 12; limiter.ratio.value = 5
  limiter.attack.value = .003; limiter.release.value = .15
  effects.connect(output); music.connect(output); output.connect(limiter); limiter.connect(context.destination)
  const noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate)
  const samples = noise.getChannelData(0)
  for (let index = 0; index < samples.length; index++) samples[index] = Math.random() * 2 - 1
  const active = new Set<() => void>()
  const beds = new Set<() => void>()
  let bed: { stop: () => void; fade: () => void } | undefined, mode: 'base' | 'bonus' = 'base', ducked = false, closed = false

  function phrase(duration: number, strength = 1, reel?: number, destination: AudioNode = effects) {
    const nodes: AudioNode[] = [], sources: AudioScheduledSourceNode[] = []
    const start = context.currentTime + .004, level = context.createGain()
    level.gain.value = clamp(strength, 0, 1.5)
    let tail: AudioNode = level
    if (reel != null && typeof context.createStereoPanner === 'function') {
      const pan = context.createStereoPanner(); pan.pan.value = clamp((reel - 2) * .27, -.7, .7)
      level.connect(pan); tail = pan; nodes.push(pan)
    }
    tail.connect(destination); nodes.push(level)
    const envelope = (source: AudioNode, settings: Envelope, at: number, length: number) => {
      const gain = context.createGain(), attack = Math.min(settings.attack ?? .008, length * .35)
      const release = Math.min(settings.release ?? length * .7, length * .8), peak = Math.max(floor, settings.gain)
      gain.gain.setValueAtTime(floor, at)
      gain.gain.exponentialRampToValueAtTime(peak, at + attack)
      gain.gain.setValueAtTime(peak, Math.max(at + attack, at + length - release))
      gain.gain.exponentialRampToValueAtTime(floor, at + length)
      source.connect(gain); gain.connect(level); nodes.push(gain)
    }
    const tone = (settings: Tone) => {
      const source = context.createOscillator(), at = start + (settings.delay ?? 0), length = Math.max(.015, settings.duration ?? duration)
      source.type = settings.type ?? 'sine'; source.frequency.setValueAtTime(Math.max(15, settings.frequency), at)
      if (settings.endFrequency != null) source.frequency.exponentialRampToValueAtTime(Math.max(15, settings.endFrequency), at + length)
      envelope(source, settings, at, length); source.start(at); source.stop(at + length + .015); sources.push(source)
    }
    const hiss = (settings: Noise) => {
      const source = context.createBufferSource(), filter = context.createBiquadFilter()
      const at = start + (settings.delay ?? 0), length = Math.max(.015, settings.duration ?? duration)
      source.buffer = noise; source.loop = true; filter.type = settings.filter ?? 'bandpass'; filter.Q.value = settings.q ?? .7
      filter.frequency.setValueAtTime(settings.frequency, at)
      if (settings.endFrequency != null) filter.frequency.exponentialRampToValueAtTime(Math.max(30, settings.endFrequency), at + length)
      source.connect(filter); envelope(filter, settings, at, length); nodes.push(filter)
      if (settings.pulse) {
        const lfo = context.createOscillator(), depth = context.createGain()
        lfo.type = 'square'; lfo.frequency.value = settings.pulse; depth.gain.value = .18
        lfo.connect(depth); depth.connect(level.gain); lfo.start(at); lfo.stop(at + length + .02)
        sources.push(lfo); nodes.push(depth)
      }
      source.start(at); source.stop(at + length + .02); sources.push(source)
    }
    let stopped = false
    const stop = () => {
      if (stopped) return
      stopped = true
      for (const source of sources) { try { source.stop() } catch { /* Already ended. */ } }
      for (const node of [...sources, ...nodes]) { try { node.disconnect() } catch { /* Already detached. */ } }
      active.delete(stop)
    }
    active.add(stop)
    return { tone, hiss, stop, start, level, sources, nodes }
  }

  const chord = (voice: ReturnType<typeof phrase>, notes: readonly number[], length: number, gain = .055, delay = 0) => notes.forEach((frequency, index) => {
    voice.tone({ frequency, endFrequency: frequency * 1.002, type: 'sine', gain, attack: .014, release: length * .7, duration: length, delay: delay + index * .065 })
    voice.tone({ frequency: frequency * 2, type: 'sine', gain: gain * .13, duration: length * .55, delay: delay + index * .065 })
  })

  function play(cue: SoundCue) {
    if (closed || context.state !== 'running') return () => {}
    if (cue.sound === 'win-music' && cue.loop) {
      const voices: OscillatorNode[] = [], levels: GainNode[] = [], at = context.currentTime
      for (const [index, frequency] of [130.81, 196, 246.94, 293.66].entries()) {
        const oscillator = context.createOscillator(), level = context.createGain()
        oscillator.type = 'sine'; oscillator.frequency.value = frequency
        level.gain.setValueAtTime(floor, at)
        level.gain.exponentialRampToValueAtTime((index ? .017 : .025) * clamp(cue.strength ?? 1, .1, 1.5), at + .15)
        oscillator.connect(level); level.connect(effects); oscillator.start()
        voices.push(oscillator); levels.push(level)
      }
      let stopped = false
      const stop = () => {
        if (stopped) return
        stopped = true
        for (const oscillator of voices) { try { oscillator.stop(); oscillator.disconnect() } catch { /* Already ended. */ } }
        for (const level of levels) level.disconnect()
        active.delete(stop)
      }
      active.add(stop)
      return stop
    }
    const duration = Math.max(.035, Math.min(120, (cue.durationMs ?? defaultDuration(cue.sound)) / 1_000))
    const voice = phrase(duration, cue.strength ?? 1, cue.reel), { tone, hiss } = voice
    switch (cue.sound) {
      case 'shutter-open': case 'shutter-close': {
        const opening = cue.sound === 'shutter-open'
        tone({ frequency: opening ? 68 : 92, endFrequency: opening ? 104 : 48, type: 'sawtooth', gain: .022, duration, release: .05 })
        hiss({ frequency: 620, endFrequency: opening ? 1_100 : 370, gain: .055, duration, pulse: 27, attack: .014, release: .055 })
        for (let at = .015; at < duration - .02; at += .034) hiss({ frequency: 2_300, gain: .018, delay: at, duration: .022, attack: .002 })
        tone({ frequency: 155, endFrequency: 65, gain: .06, duration: .07, delay: Math.max(0, duration - .07) }); break
      }
      case 'reel-spin':
        hiss({ frequency: 650, endFrequency: 800, gain: .035, duration, pulse: 24, release: .06 })
        tone({ frequency: 52, type: 'sawtooth', gain: .009, duration, release: .06 }); break
      case 'reel-land': case 'paper-land': case 'chip-land': case 'upgrade-stamp': {
        const metal = cue.sound !== 'paper-land'
        tone({ frequency: metal ? 185 : 120, endFrequency: 48, gain: .085, duration: .13 })
        hiss({ frequency: metal ? 1_650 : 850, endFrequency: 350, gain: .06, duration: .07, attack: .002 })
        if (metal) tone({ frequency: 1_160, endFrequency: 920, gain: .025, duration: .16, delay: .018 })
        if (cue.sound === 'upgrade-stamp') chord(voice, [440, 554.37, 659.25], .22, .033, .035)
        break
      }
      case 'paper-flick':
        hiss({ frequency: 1_100, endFrequency: 4_300, gain: .085, duration: .095, attack: .005 })
        hiss({ frequency: 3_800, endFrequency: 1_400, gain: .035, duration: .09, delay: .065 })
        tone({ frequency: 320, endFrequency: 185, gain: .014, duration: .075 }); break
      case 'gadget-reveal':
        hiss({ frequency: 2_100, gain: .025, duration: .07 })
        chord(voice, [330, 495], .2, .04); break
      case 'scatter-land': case 'bonus-award': case 'bonus-trigger': case 'chip-win':
        chord(voice, cue.sound === 'bonus-trigger' ? [261.63, 329.63, 392, 523.25] : cue.sound === 'bonus-award' ? [523.25, 659.25, 783.99] : [392, 523.25], duration * .65, .04)
        hiss({ frequency: 3_800, gain: .025, duration: .1 }); break
      case 'drone-rotor':
        tone({ frequency: 79, endFrequency: 87, type: 'sawtooth', gain: .018, duration, release: .1 })
        tone({ frequency: 157, endFrequency: 172, type: 'sine', gain: .014, duration, release: .1 })
        hiss({ frequency: 450, endFrequency: 900, gain: .045, duration, pulse: 31, release: .1 }); break
      case 'rocket-whoosh':
        hiss({ frequency: 420, endFrequency: 3_800, gain: .09, duration, attack: .025, release: .09 })
        tone({ frequency: 100, endFrequency: 240, type: 'sawtooth', gain: .018, duration }); break
      case 'rocket-impact':
        hiss({ frequency: 720, endFrequency: 150, filter: 'lowpass', gain: .16, duration: duration * .85, attack: .002 })
        tone({ frequency: 135, endFrequency: 32, gain: .17, duration: .3, attack: .002 })
        hiss({ frequency: 2_400, endFrequency: 500, gain: .035, duration: .12 }); break
      case 'emp-charge': case 'laser-charge':
        tone({ frequency: cue.sound === 'emp-charge' ? 130 : 280, endFrequency: 980, type: 'sine', gain: .035, duration, attack: .05, release: .035 })
        hiss({ frequency: 2_100, gain: .025, pulse: 19, duration, attack: .06 }); break
      case 'emp-strike':
        hiss({ frequency: 2_700, endFrequency: 500, gain: .09, duration, pulse: 44, attack: .002, release: .17 })
        tone({ frequency: 98, endFrequency: 36, type: 'sawtooth', gain: .045, duration: .4 })
        for (const delay of [.025, .09, .16, .27]) hiss({ frequency: 5_500, gain: .045, delay, duration: .025, attack: .001 })
        break
      case 'hacker-code':
        hiss({ frequency: 1_500, endFrequency: 3_200, gain: .025, pulse: 27, duration })
        for (let index = 0; index < 8; index++) tone({ frequency: [310, 466, 349, 622][index % 4], type: 'square', gain: .012, delay: index * .045, duration: .022, attack: .002 })
        break
      case 'laser-zap':
        tone({ frequency: 1_900, endFrequency: 135, type: 'sawtooth', gain: .045, duration: .24, attack: .002 })
        hiss({ frequency: 5_800, endFrequency: 700, gain: .075, duration: .28, attack: .002 }); break
      case 'split':
        hiss({ frequency: 650, endFrequency: 4_500, gain: .05, duration: .16, attack: .006 })
        tone({ frequency: 285, endFrequency: 570, type: 'sine', gain: .04, duration: .2 })
        tone({ frequency: 570, endFrequency: 285, type: 'sine', gain: .025, duration: .2, delay: .045 }); break
      case 'tumble':
        hiss({ frequency: 800, endFrequency: 200, gain: .04, duration: duration * .6, attack: .02 })
        for (let index = 0; index < 5; index++) tone({ frequency: 130 + index * 31, endFrequency: 55, gain: .03, delay: index * .036, duration: .09 })
        break
      case 'way-pay': chord(voice, [523.25, 659.25, 783.99], .2, .035); break
      case 'win-count': case 'outro-count':
        tone({ frequency: 784, type: 'sine', gain: .016, duration, release: .08 })
        hiss({ frequency: 3_100, gain: .02, pulse: 17, duration, attack: .015, release: .06 }); break
      case 'win-music':
        chord(voice, [130.81, 196, 246.94, 293.66], Math.max(.2, duration - .3), .018)
        tone({ frequency: 65.41, type: 'sine', gain: .025, duration }); break
      case 'win-end': case 'outro-end': chord(voice, [392, 523.25, 659.25], .5, .045); break
      case 'tier-big': case 'tier-mega': case 'tier-epic': case 'tier-max': {
        const lift = ['tier-big', 'tier-mega', 'tier-epic', 'tier-max'].indexOf(cue.sound)
        chord(voice, [261.63, 329.63, 392, 523.25].map(note => note * 2 ** (lift / 12)), .4, .045)
        tone({ frequency: 85, endFrequency: 42, gain: .06, duration: .24 }); break
      }
      case 'transition':
        hiss({ frequency: 240, endFrequency: 4_300, gain: .065, duration, attack: .12, release: .12 })
        tone({ frequency: 65, endFrequency: 130, type: 'sine', gain: .045, duration }); break
    }
    // A silent audio-clock sentinel releases every layer after its tail. It is
    // stopped with the phrase, so no detached cleanup timer can restart audio.
    const sentinel = context.createOscillator(), silent = context.createGain()
    silent.gain.value = 0; sentinel.connect(silent); silent.connect(effects)
    sentinel.start(voice.start); sentinel.stop(voice.start + duration + 1)
    sentinel.onended = voice.stop; voice.sources.push(sentinel); voice.nodes.push(silent)
    return voice.stop
  }

  function stopMusic() { for (const stop of [...beds]) stop(); bed = undefined }
  function setMode(next: 'base' | 'bonus') {
    if (closed || context.state !== 'running') return
    if (bed && mode === next) return
    const previous = bed; mode = next
    const voices: AudioScheduledSourceNode[] = [], nodes: AudioNode[] = []
    const gain = context.createGain(), now = context.currentTime
    gain.gain.setValueAtTime(floor, now); gain.gain.exponentialRampToValueAtTime(1, now + .6)
    gain.connect(music); nodes.push(gain)
    const base = next === 'bonus' ? 73.42 : 65.41
    for (const [ratio, volume] of [[1, .12], [1.5, .035], [2.001, .012]]) {
      const oscillator = context.createOscillator(), level = context.createGain()
      oscillator.type = 'sine'; oscillator.frequency.value = base * ratio; level.gain.value = volume
      oscillator.connect(level); level.connect(gain); oscillator.start(); voices.push(oscillator); nodes.push(level)
    }
    const air = context.createBufferSource(), filter = context.createBiquadFilter(), airLevel = context.createGain()
    air.buffer = noise; air.loop = true; filter.type = 'bandpass'; filter.frequency.value = next === 'bonus' ? 1_100 : 500
    airLevel.gain.value = .018; air.connect(filter); filter.connect(airLevel); airLevel.connect(gain); air.start()
    voices.push(air); nodes.push(filter, airLevel)
    const pulse = context.createOscillator(), pulseDepth = context.createGain()
    pulse.frequency.value = next === 'bonus' ? 3 : 2; pulseDepth.gain.value = .006
    pulse.connect(pulseDepth); pulseDepth.connect(airLevel.gain); pulse.start(); voices.push(pulse); nodes.push(pulseDepth)
    let stopped = false
    const stop = () => {
      if (stopped) return
      stopped = true
      for (const source of voices) { try { source.stop(); source.disconnect() } catch { /* Already stopped. */ } }
      for (const node of nodes) node.disconnect()
      active.delete(stop); beds.delete(stop)
    }
    const fade = () => {
      const at = context.currentTime
      gain.gain.cancelScheduledValues(at); gain.gain.setValueAtTime(1, at); gain.gain.exponentialRampToValueAtTime(floor, at + .6)
      const sentinel = context.createOscillator(), silent = context.createGain()
      silent.gain.value = 0; sentinel.connect(silent); silent.connect(music)
      sentinel.onended = stop; sentinel.start(); sentinel.stop(at + .6); voices.push(sentinel); nodes.push(silent)
    }
    active.add(stop); beds.add(stop); bed = { stop, fade }
    previous?.fade()
    music.gain.cancelScheduledValues(context.currentTime)
    music.gain.setTargetAtTime(ducked ? 0 : .11, context.currentTime, .08)
  }

  return {
    resume: () => context.resume(), isRunning: () => !closed && context.state === 'running', play, setMode,
    duck(active) {
      ducked = active
      const now = context.currentTime
      music.gain.cancelScheduledValues(now)
      music.gain.setValueAtTime(music.gain.value, now)
      music.gain.linearRampToValueAtTime(active ? 0 : .11, now + .25)
    },
    stopMusic,
    close() { if (closed) return; closed = true; stopMusic(); for (const stop of [...active]) stop(); void context.close().catch(() => {}) },
  }
}

function defaultDuration(sound: CabinetSound) {
  const durations: Partial<Record<CabinetSound, number>> = {
    'reel-spin': 120_000, 'shutter-open': CABINET_TIMING.doorOpenMs, 'shutter-close': CABINET_TIMING.doorCloseMs, 'paper-flick': 180,
    'drone-rotor': 1_000, 'rocket-whoosh': 620, 'rocket-impact': 620, 'emp-strike': 600,
    'emp-charge': 450, 'laser-charge': 450, 'hacker-code': 450, 'tumble': 450,
    'transition': 650, 'bonus-trigger': 650, 'bonus-award': 420,
  }
  return durations[sound] ?? 280
}
