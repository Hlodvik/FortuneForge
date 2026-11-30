import { useLayoutEffect, useRef, type CSSProperties } from 'react'
import { EFFECT_ATLASES, type EffectAtlas, type EffectId } from './atlasRegistry.js'
import { atlasFramePosition, atlasPlaybackTracks, startAtlasPlayback, type FrameTrack } from './framePlayback.js'
import './effects.css'

function FrameLayer({ atlas, track, delayMs, durationMs, reducedMotion }: { atlas: EffectAtlas; track: FrameTrack; delayMs: number; durationMs?: number; reducedMotion: boolean }) {
  const element = useRef<HTMLSpanElement>(null)
  const totalDelay = delayMs + (track.delayMs ?? 0)
  const mask = atlas.mask && EFFECT_ATLASES[atlas.mask.atlas]
  const maskStyle: CSSProperties = mask && atlas.mask ? {
    maskImage: `url("${mask.source}"), linear-gradient(90deg, transparent ${atlas.mask.leftInset ?? 0}%, #000 ${atlas.mask.leftInset ?? 0}%)`,
    maskSize: `${mask.columns * 100}% ${mask.rows * 100}%, 100% 100%`, maskPosition: `${atlasFramePosition(mask, atlas.mask.frame)}, 0% 0%`, maskRepeat: 'no-repeat', maskComposite: 'intersect',
  } : {}
  useLayoutEffect(() => {
    const target = element.current
    if (!target) return
    return startAtlasPlayback({ ...atlas, ...track }, sample => {
      target.dataset.frame = String(sample.frame)
      target.style.backgroundPosition = sample.backgroundPosition
      target.style.visibility = sample.visible ? 'visible' : 'hidden'
      const offset = atlas.registration?.frameOffsets?.[sample.frame]
      target.style.transform = `translate(${(offset?.x ?? 0) + (track.offsetX ?? 0)}%, ${(offset?.y ?? 0) + (track.offsetY ?? 0)}%) rotate(${track.rotation ?? 0}deg)`
    }, { delayMs: totalDelay, durationMs: durationMs === undefined ? undefined : Math.max(0, durationMs - (track.delayMs ?? 0)), reducedMotion, clock: { now: () => performance.now(), request: callback => requestAnimationFrame(callback), cancel: id => cancelAnimationFrame(id) } })
  }, [atlas, track, totalDelay, durationMs, reducedMotion])
  return <span ref={element} className={`cp-frame-sprite${atlas.fit === 'fill' ? ' cp-frame-sprite--fill' : ''}`}
    style={{ '--cp-frame-aspect': atlas.aspectRatio, '--cp-frame-width-scale': (atlas.registration?.widthScale ?? 1) * (track.scale ?? 1), '--cp-frame-height-scale': (atlas.registration?.heightScale ?? 1) * (track.scale ?? 1), opacity: track.opacity ?? 1, backgroundImage: `url("${atlas.source}")`, backgroundSize: `${atlas.columns * 100}% ${atlas.rows * 100}%`, visibility: totalDelay > 0 && !reducedMotion ? 'hidden' : 'visible', ...maskStyle } as CSSProperties} />
}

/** Raster frame playback is independent of the authoritative event queue and target selection. */
export function FrameSprite({ effect, delayMs = 0, durationMs, reducedMotion = false, className = '', style }: {
  effect: EffectId
  delayMs?: number
  durationMs?: number
  reducedMotion?: boolean
  className?: string
  style?: CSSProperties
}) {
  const atlas = EFFECT_ATLASES[effect]
  if (!atlas) return null
  return <span aria-hidden="true" data-effect={effect} className={`cp-raster-host ${className}`} style={style}>
    {atlasPlaybackTracks(atlas).map((track, index) => <FrameLayer key={index} atlas={atlas} track={track} delayMs={delayMs} durationMs={durationMs} reducedMotion={reducedMotion} />)}
  </span>
}
