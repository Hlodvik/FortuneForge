export const CIPHER_SOUNDS = [
  'reel-spin', 'reel-land', 'scatter-land', 'gadget-reveal',
  'shutter-open', 'shutter-close', 'paper-flick', 'paper-land',
  'chip-win', 'chip-land', 'upgrade-stamp', 'drone-rotor',
  'rocket-whoosh', 'rocket-impact', 'emp-charge', 'emp-strike',
  'hacker-code', 'laser-charge', 'laser-zap', 'split', 'tumble',
  'way-pay', 'bonus-trigger', 'bonus-award', 'transition',
  'win-count', 'win-music', 'win-end', 'outro-count', 'outro-end',
  'tier-big', 'tier-mega', 'tier-epic', 'tier-max',
  'ui-click', 'bet-tick', 'ui-close', 'bonus-open', 'ui-confirm', 'spin-press', 'bonus-dismiss', 'anticipation', 'laser-banner', 'win-music-end',
  'radio-excellent', 'radio-secured', 'radio-success',
] as const
export type CabinetSound = typeof CIPHER_SOUNDS[number]

export type SoundCue = { sound: CabinetSound; durationMs?: number; strength?: number; reel?: number; loop?: boolean; offsetMs?: number; releaseMs?: number; variant?: number }
export type SoundStop = (() => void) & { preserveOnTransition?: boolean; fadeOut?: (durationMs: number) => void; onEnded?: (listener: () => void) => void }
export type AudioTag = 'event' | 'counter' | 'win' | 'reels' | 'music' | 'music-tail' | 'reaction'
export type AudioStep = { atMs: number; tag: AudioTag } & (
  | { kind: 'sound'; cue: SoundCue }
  | { kind: 'duck'; active: boolean }
  | { kind: 'counter-done' }
)
export type AudioTimers = {
  setTimeout(callback: () => void, delayMs: number): unknown
  clearTimeout(handle: unknown): void
}
export type CipherSoundRuntime = {
  resume(): Promise<void>
  isRunning(): boolean
  play(cue: SoundCue): SoundStop
  setMode(mode: 'base' | 'bonus'): void
  duck(active: boolean): void
  stopMusic(): void
  close(): void
}
