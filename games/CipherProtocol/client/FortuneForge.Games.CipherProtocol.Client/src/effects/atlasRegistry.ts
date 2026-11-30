import type { LayeredAtlasSpec } from './framePlayback.js'
import droneRocket from '../assets/effects/drone-rocket-v1.png?no-inline'
import droneImpact from '../assets/effects/drone-impact-v1.png?no-inline'
import empLoop from '../assets/effects/emp-loop-v1.png?no-inline'
import empStrike from '../assets/effects/emp-strike-v1.png?no-inline'
import intelCollection from '../assets/effects/intel-collection-v1.png?no-inline'
import chipUpgrade from '../assets/effects/chip-upgrade-v1.png?no-inline'
import scatterSmoke from '../assets/effects/scatter-smoke-v1.png?no-inline'
import winCell from '../assets/effects/win-cell-v1.png?no-inline'
import winColumn from '../assets/effects/win-column-v1.png?no-inline'
import chipFlip from '../assets/effects/chip-flip-v2.png?no-inline'
import wildExplosion from '../assets/effects/wild-explosion-v1.png?no-inline'
import wildBurst from '../assets/effects/wild-burst-v1.png?no-inline'
import empSparks from '../assets/effects/emp-sparks-v1.png?no-inline'
import empSquiggles from '../assets/effects/emp-squiggles-v1.png?no-inline'
import coinParticles from '../assets/effects/coin-particles-v1.png?no-inline'
import coinOrbit from '../assets/effects/coin-orbit-v1.png?no-inline'
import rocketShine from '../assets/effects/rocket-shine-v1.png?no-inline'
import laserZap from '../assets/effects/laser-zap-v1.png?no-inline'
import droneActor from '../assets/effects/drone-actor-v1.png?no-inline'
import hackerSplit from '../assets/effects/hacker-split-v1.png?no-inline'
import laserRemoval from '../assets/effects/laser-removal-v1.png?no-inline'
import decoyCopy from '../assets/effects/decoy-copy-v1.png?no-inline'

export type EffectId = 'drone-actor' | 'drone-rocket' | 'drone-impact' | 'rocket-shine' | 'emp-loop' | 'emp-strike' | 'emp-sparks' | 'emp-sparks-idle' | 'emp-squiggles' | 'emp-squiggles-elite' | 'laser-zap' | 'laser-removal' | 'hacker-split' | 'decoy-copy' | 'intel-collection' | 'scatter-smoke' | 'bomb-smoke' | 'chip-flip' | 'chip-upgrade' | 'coin-particles' | 'coin-orbit' | 'wild-explosion' | 'wild-burst' | 'bonus-breach' | 'win-cell' | 'win-column'
export type EffectAtlas = LayeredAtlasSpec & {
  source: string
  sampled?: boolean
  aspectRatio: number
  previewAspectRatio?: number
  fit?: 'contain' | 'fill'
  registration?: { widthScale: number; heightScale: number; frameOffsets?: readonly { x: number; y: number }[] }
  mask?: { atlas: EffectId; frame: number; leftInset?: number }
}

const steps = (frames: readonly number[], durationMs: number) => frames.map(frame => ({ frame, durationMs }))
const glintOrder = [1, 2, 3, 4, 5, 6, 7, 0, 9, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
const scatter: EffectAtlas = { source: scatterSmoke, columns: 4, rows: 4, frameCount: 13, fps: 30, posterFrame: 3, loop: false, holdLastFrame: false, aspectRatio: 1261 / 1247, tracks: [{ delayMs: 333.3, opacity: .7 }] }
const squigglePulse = Array.from({ length: 7 }, (_, frame) => ({ frame, durationMs: (frame >= 5 ? 2 : 1) * 1_000 / 30 }))
const squiggles: EffectAtlas = { source: empSquiggles, columns: 3, rows: 3, frameCount: 7, fps: 30, posterFrame: 4, loop: false, holdLastFrame: false, aspectRatio: 1,
  tracks: [{ delayMs: 33.3, sequence: [...squigglePulse, { frame: -1, durationMs: 100 }, ...squigglePulse], opacity: .85, offsetX: -16, rotation: -20 },
    { delayMs: 33.3, sequence: [...squigglePulse, { frame: -1, durationMs: 66.7 }, ...squigglePulse], opacity: .75, offsetX: 16, rotation: 30 },
    { delayMs: 100, sequence: [...squigglePulse, { frame: -1, durationMs: 133.3 }, ...squigglePulse], opacity: .65, offsetY: -10, rotation: 90 }] }

// This is the sole owner of generated VFX asset layout and playback metadata.
// Original atlases are registered here after asset generation and visual inspection.
export const EFFECT_ATLASES: Readonly<Partial<Record<EffectId, EffectAtlas>>> = Object.freeze({
  'drone-actor': { source: droneActor, sampled: true, columns: 4, rows: 2, frameCount: 8, fps: 15, posterFrame: 3, loop: false, holdLastFrame: true, aspectRatio: 1 },
  'drone-rocket': { source: droneRocket, columns: 2, rows: 2, frameCount: 4, fps: 30, posterFrame: 1, loop: true, holdLastFrame: false, aspectRatio: 1 },
  'drone-impact': { source: droneImpact, columns: 3, rows: 3, frameCount: 9, fps: 15, posterFrame: 1, loop: false, holdLastFrame: false, aspectRatio: 1 },
  'rocket-shine': { source: rocketShine, columns: 4, rows: 4, frameCount: 15, fps: 15, posterFrame: 6, loop: false, holdLastFrame: false, aspectRatio: 1261 / 1247, tracks: [{ delayMs: 366.7, opacity: .75 }], mask: { atlas: 'drone-rocket', frame: 1, leftInset: 23 } },
  'emp-loop': { source: empLoop, columns: 4, rows: 3, frameCount: 11, fps: 30, posterFrame: 0, loop: false, holdLastFrame: false, aspectRatio: .75, previewAspectRatio: .25, fit: 'fill', registration: { widthScale: 2, heightScale: 1.18 }, sequence: steps(Array.from({ length: 45 }, (_, frame) => frame % 11), 1_000 / 30) },
  'emp-strike': { source: empStrike, columns: 6, rows: 3, frameCount: 18, fps: 30, posterFrame: 16, loop: false, holdLastFrame: false, aspectRatio: .5, previewAspectRatio: .25, fit: 'fill', registration: { widthScale: 1.2, heightScale: 1.06 } },
  'emp-sparks': { source: empSparks, columns: 3, rows: 2, frameCount: 6, fps: 24, posterFrame: 3, loop: false, holdLastFrame: false, aspectRatio: 2 / 3, previewAspectRatio: 1, tracks: [{ delayMs: 200, offsetY: -10 }, { delayMs: 500, offsetY: -10 }] },
  'emp-sparks-idle': { source: empSparks, columns: 3, rows: 2, frameCount: 6, fps: 10, posterFrame: 0, loop: false, holdLastFrame: false, aspectRatio: 2 / 3, previewAspectRatio: 1, tracks: [{ delayMs: 33.3, opacity: .6 }] },
  'emp-squiggles': squiggles,
  'emp-squiggles-elite': { ...squiggles, tracks: [...squiggles.tracks!, ...squiggles.tracks!.map(track => ({ ...track, offsetY: 12, rotation: (track.rotation ?? 0) + 180, opacity: .5 }))] },
  'laser-zap': { source: laserZap, columns: 3, rows: 3, frameCount: 8, fps: 30, posterFrame: 1, loop: false, holdLastFrame: false, aspectRatio: 1,
    tracks: [{ delayMs: 266.7, sequence: steps([...Array(8).keys(), ...Array(8).keys()], 1_000 / 30), scale: .75, opacity: .75 }, { delayMs: 400, sequence: steps([...Array(8).keys(), ...Array(8).keys()], 1_000 / 30), scale: .9, opacity: .6 }] },
  'intel-collection': { source: intelCollection, columns: 3, rows: 3, frameCount: 7, fps: 14, posterFrame: 3, loop: false, holdLastFrame: false, aspectRatio: 1,
    tracks: [{ delayMs: 133.3, opacity: .6 }, { delayMs: 133.3, fps: 20, opacity: .35, scale: .85 }] },
  'chip-flip': { source: chipFlip, columns: 4, rows: 3, frameCount: 10, fps: 30, posterFrame: 3, loop: false, holdLastFrame: false, aspectRatio: .75, previewAspectRatio: 1,
    tracks: [{ delayMs: 166.7, sequence: steps([0, 1, 5, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1, 5, 2, 3, 4, 5, 6, 7, 8], 1_000 / 30) }],
    registration: { widthScale: 1.5, heightScale: 1.5 } },
  'chip-upgrade': { source: chipUpgrade, columns: 4, rows: 3, frameCount: 10, fps: 30, posterFrame: 4, loop: false, holdLastFrame: false, aspectRatio: .75,
    tracks: [{ delayMs: 100, sequence: steps([...Array(10).keys(), ...Array(10).keys()], 1_000 / 30), opacity: .65, scale: .75 },
      { delayMs: 33.3, sequence: glintOrder.map((frame, index) => ({ frame, durationMs: index === 8 ? 66.7 : 1_000 / 30 })), opacity: .65 }] },
  'coin-particles': { source: coinParticles, columns: 2, rows: 2, frameCount: 4, fps: 1_000 / 63.98, posterFrame: 0, loop: false, holdLastFrame: false, aspectRatio: 1, tracks: [{ delayMs: 175.2, opacity: .75 }, { delayMs: 495.1, opacity: .65 }] },
  'coin-orbit': { source: coinOrbit, columns: 3, rows: 3, frameCount: 7, fps: 30, posterFrame: 2, loop: false, holdLastFrame: false, aspectRatio: 1263 / 1246,
    tracks: [{ delayMs: 133.3, sequence: steps([...Array(7).keys(), ...Array(7).keys(), ...Array(7).keys()], 1_000 / 30), opacity: .7 },
      { delayMs: 166.7, sequence: steps([...Array(7).keys(), ...Array(7).keys(), ...Array(7).keys()], 1_000 / 30), opacity: .5, rotation: 25 },
      { delayMs: 200, sequence: steps([...Array(7).keys(), ...Array(7).keys(), ...Array(7).keys()], 1_000 / 30), opacity: .4, rotation: -25 }] },
  'scatter-smoke': scatter,
  'bonus-breach': scatter,
  'bomb-smoke': { ...scatter, tracks: [{ delayMs: 166.7, opacity: .7 }] },
  'win-cell': { source: winCell, columns: 4, rows: 3, frameCount: 11, fps: 10, posterFrame: 0, loop: false, holdLastFrame: false, aspectRatio: .75, previewAspectRatio: 1, fit: 'fill', registration: { widthScale: 1.3, heightScale: 1.8 }, tracks: [{ opacity: .7 }] },
  'win-column': { source: winColumn, columns: 4, rows: 3, frameCount: 11, fps: 20, posterFrame: 0, loop: false, holdLastFrame: false, aspectRatio: .75, previewAspectRatio: .25, fit: 'fill', registration: { widthScale: 2, heightScale: 1.2 }, tracks: [{ opacity: .6, sequence: steps([...Array(11).keys(), ...Array(11).keys()], 50) }] },
  'wild-explosion': { source: wildExplosion, columns: 5, rows: 4, frameCount: 19, fps: 30, posterFrame: 5, loop: false, holdLastFrame: false, aspectRatio: .8, tracks: [{ opacity: .75 }] },
  'wild-burst': { source: wildBurst, columns: 3, rows: 3, frameCount: 7, fps: 15, posterFrame: 3, loop: false, holdLastFrame: false, aspectRatio: 1,
    sequence: [{ frame: 1, durationMs: 66.7 }, { frame: 2, durationMs: 66.7 }, { frame: 3, durationMs: 66.7 }, { frame: 4, durationMs: 66.7 }, { frame: 5, durationMs: 66.7 }, { frame: 6, durationMs: 433.2 }, { frame: 0, durationMs: 233.3 }], tracks: [{ opacity: .4 }] },
  'hacker-split': { source: hackerSplit, sampled: true, columns: 4, rows: 4, frameCount: 16, fps: 24, posterFrame: 6, loop: false, holdLastFrame: false, aspectRatio: 1, tracks: [{ opacity: .75 }] },
  'laser-removal': { source: laserRemoval, sampled: true, columns: 4, rows: 4, frameCount: 16, fps: 24, posterFrame: 5, loop: false, holdLastFrame: false, aspectRatio: 1, tracks: [{ opacity: .8 }] },
  'decoy-copy': { source: decoyCopy, sampled: true, columns: 4, rows: 4, frameCount: 16, fps: 24, posterFrame: 6, loop: false, holdLastFrame: false, aspectRatio: 1, tracks: [{ opacity: .65 }] },
})

let preload: Promise<void> | undefined
export function preloadEffectAtlases(): Promise<void> {
  if (typeof Image === 'undefined') return Promise.resolve()
  return preload ??= Promise.all([...new Set(Object.values(EFFECT_ATLASES).map(atlas => atlas.source))].map(source => new Promise<void>(resolve => {
    const image = new Image()
    image.onload = () => { void image.decode().catch(() => {}).then(() => resolve()) }
    image.onerror = () => resolve()
    image.src = source
  }))).then(() => {})
}
