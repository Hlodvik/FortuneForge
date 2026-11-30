export type FrameStep = { frame: number; durationMs: number }
export type FrameAtlasSpec = {
  columns: number
  rows: number
  frameCount: number
  fps: number
  posterFrame: number
  loop: boolean
  holdLastFrame: boolean
  sequence?: readonly FrameStep[]
}
export type FrameTrack = { delayMs?: number; sequence?: readonly FrameStep[]; fps?: number; opacity?: number; scale?: number; offsetX?: number; offsetY?: number; rotation?: number }
export type LayeredAtlasSpec = FrameAtlasSpec & { tracks?: readonly FrameTrack[] }

export function validateFrameAtlas(spec: FrameAtlasSpec): void {
  if (!Number.isInteger(spec.columns) || spec.columns < 1 || !Number.isInteger(spec.rows) || spec.rows < 1 ||
    !Number.isInteger(spec.frameCount) || spec.frameCount < 1 || spec.frameCount > spec.columns * spec.rows ||
    !Number.isFinite(spec.fps) || spec.fps <= 0 || !Number.isInteger(spec.posterFrame) || spec.posterFrame < 0 ||
    spec.posterFrame >= spec.frameCount || spec.sequence !== undefined && (!spec.sequence.length ||
      spec.sequence.some(step => !Number.isInteger(step.frame) || step.frame < -1 || step.frame >= spec.frameCount || !Number.isFinite(step.durationMs) || step.durationMs <= 0))) throw new Error('The effect atlas has invalid frame metadata.')
}

export const atlasPlaybackDurationMs = (spec: FrameAtlasSpec) => spec.sequence
  ? spec.sequence.reduce((total, step) => total + step.durationMs, 0)
  : spec.frameCount / spec.fps * 1_000
const DEFAULT_TRACKS: readonly FrameTrack[] = Object.freeze([Object.freeze({})])
export const atlasPlaybackTracks = (spec: LayeredAtlasSpec): readonly FrameTrack[] => spec.tracks?.length ? spec.tracks : DEFAULT_TRACKS
export const layeredPlaybackDurationMs = (spec: LayeredAtlasSpec) => Math.max(...atlasPlaybackTracks(spec).map(track =>
  (track.delayMs ?? 0) + atlasPlaybackDurationMs({ ...spec, ...track })))

export function atlasFramePosition(spec: FrameAtlasSpec, frame: number): string {
  const column = frame % spec.columns, row = Math.floor(frame / spec.columns)
  return `${spec.columns === 1 ? 0 : column / (spec.columns - 1) * 100}% ${spec.rows === 1 ? 0 : row / (spec.rows - 1) * 100}%`
}

/** Sampling is cosmetic only. It does not complete a game event or alter an outcome. */
export function sampleAtlasFrame(spec: FrameAtlasSpec, elapsedMs: number, reducedMotion = false) {
  const duration = atlasPlaybackDurationMs(spec), elapsed = Math.max(0, elapsedMs)
  const complete = !spec.loop && elapsed >= duration
  const localTime = spec.loop ? elapsed % duration : Math.min(elapsed, duration)
  let frame = Math.min(Math.floor(localTime * spec.fps / 1_000), spec.frameCount - 1)
  if (spec.sequence) {
    let boundary = 0
    frame = spec.sequence.at(-1)!.frame
    for (const step of spec.sequence) {
      boundary += step.durationMs
      if (localTime < boundary) { frame = step.frame; break }
    }
  }
  if (reducedMotion) frame = spec.posterFrame
  return {
    frame,
    complete: !reducedMotion && complete,
    visible: reducedMotion || frame >= 0 && (!complete || spec.holdLastFrame),
    backgroundPosition: atlasFramePosition(spec, Math.max(0, frame)),
  }
}

export type FrameSample = ReturnType<typeof sampleAtlasFrame>
export type FrameClock = { now: () => number; request: (callback: (now: number) => void) => number; cancel: (id: number) => void }

/** A cancellable visual clock. Cleanup also guards an already queued callback after fast-forward. */
export function startAtlasPlayback(spec: FrameAtlasSpec, onFrame: (sample: FrameSample) => void,
  { clock, delayMs = 0, durationMs, reducedMotion = false }: { clock: FrameClock; delayMs?: number; durationMs?: number; reducedMotion?: boolean }) {
  validateFrameAtlas(spec)
  const started = clock.now()
  let pending: number | null = null, stopped = false
  const paint = (now: number) => {
    if (stopped) return
    const elapsed = now - started - delayMs
    const sample = sampleAtlasFrame(spec, elapsed, reducedMotion)
    const expired = !reducedMotion && durationMs !== undefined && elapsed >= durationMs
    onFrame({ ...sample, complete: expired || sample.complete, visible: !expired && (reducedMotion || elapsed >= 0) && sample.visible })
    if (!reducedMotion && !expired && !sample.complete) pending = clock.request(paint)
  }
  paint(started)
  return () => { stopped = true; if (pending !== null) clock.cancel(pending) }
}
