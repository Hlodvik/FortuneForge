import source from './assets/art/reference/aura-motion.json?raw'

type Curve = number[] | 'stepped'
type OpacityFrame = { time?: number; value: number; curve?: Curve }
type DeformFrame = { time?: number; offset?: number; vertices?: number[]; curve?: Curve }
type Motion = { opacity: OpacityFrame[]; deformation: DeformFrame[] }
export type AuraLayer = { name: string; image: string; vertices: number[]; opacity: number; additive: boolean; enter: Motion; loop: Motion }
export const OLYMPUS_AURA = JSON.parse(source) as {
  projectionWidth: number; enterSeconds: number; loopSeconds: number; layers: AuraLayer[]
}

function ease(progress: number, curve?: Curve) {
  if (curve === 'stepped') return 0
  if (!curve) return progress
  const bezier = (time: number, a: number, b: number) => 3 * (1 - time) ** 2 * time * a + 3 * (1 - time) * time ** 2 * b + time ** 3
  let low = 0, high = 1
  for (let i = 0; i < 14; i++) {
    const middle = (low + high) / 2
    if (bezier(middle, curve[0], curve[2]) < progress) low = middle
    else high = middle
  }
  return bezier((low + high) / 2, curve[1], curve[3])
}

function sample<T extends { time?: number; curve?: Curve }>(frames: T[], time: number, values: (frame: T) => number[], fallback: number[]) {
  if (!frames.length || time < (frames[0].time ?? 0)) return fallback
  let index = 0
  while (index + 1 < frames.length && time >= (frames[index + 1].time ?? 0)) index++
  const from = values(frames[index])
  const next = frames[index + 1]
  if (!next) return from
  const start = frames[index].time ?? 0
  const progress = ease(Math.max(0, Math.min(1, (time - start) / ((next.time ?? 0) - start))), frames[index].curve)
  const to = values(next)
  return from.map((value, component) => value + (to[component] - value) * progress)
}

/** Evaluates only captured display meshes. It never generates or changes a paid outcome. */
export function sampleOlympusAura(layer: AuraLayer, elapsedSeconds: number) {
  const looping = elapsedSeconds >= OLYMPUS_AURA.enterSeconds
  const motion = looping ? layer.loop : layer.enter
  const time = looping ? (elapsedSeconds - OLYMPUS_AURA.enterSeconds) % OLYMPUS_AURA.loopSeconds : Math.max(0, elapsedSeconds)
  const opacityAtEntryEnd = sample(layer.enter.opacity, OLYMPUS_AURA.enterSeconds, frame => [frame.value], [layer.opacity])
  const opacity = sample(motion.opacity, time, frame => [frame.value], looping ? opacityAtEntryEnd : [layer.opacity])[0]
  const deformation = sample(motion.deformation, time, frame => {
    const offsets = Array(layer.vertices.length).fill(0) as number[]
    frame.vertices?.forEach((value, index) => { offsets[(frame.offset ?? 0) + index] = value })
    return offsets
  }, Array(layer.vertices.length).fill(0))
  const vertices = layer.vertices.map((value, index) => value + deformation[index])
  const x = vertices.filter((_, index) => index % 2 === 0), y = vertices.filter((_, index) => index % 2 === 1)
  return { opacity, x: Math.min(...x), y: -Math.max(...y), width: Math.max(...x) - Math.min(...x), height: Math.max(...y) - Math.min(...y) }
}
