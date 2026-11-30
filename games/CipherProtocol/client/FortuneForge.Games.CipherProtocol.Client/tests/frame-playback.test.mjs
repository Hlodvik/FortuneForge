import test from 'node:test'
import assert from 'node:assert/strict'
import { atlasFramePosition, atlasPlaybackDurationMs, atlasPlaybackTracks, layeredPlaybackDurationMs, sampleAtlasFrame, startAtlasPlayback, validateFrameAtlas } from '../dist/types/effects/framePlayback.js'

const atlas = { columns: 4, rows: 2, frameCount: 8, fps: 10, posterFrame: 4, loop: false, holdLastFrame: false }
test('row-major sampling visits the second row without stretching the frame grid', () => {
  assert.equal(sampleAtlasFrame(atlas, 0).backgroundPosition, '0% 0%')
  assert.equal(sampleAtlasFrame(atlas, 300).backgroundPosition, '100% 0%')
  assert.equal(sampleAtlasFrame(atlas, 400).backgroundPosition, '0% 100%')
  assert.equal(sampleAtlasFrame(atlas, 700).backgroundPosition, '100% 100%')
})
test('one-shot, looping and reduced-motion playback have distinct end behavior', () => {
  assert.deepEqual(sampleAtlasFrame(atlas, 900), { frame: 7, complete: true, visible: false, backgroundPosition: '100% 100%' })
  assert.equal(sampleAtlasFrame({ ...atlas, loop: true }, 900).frame, 1)
  assert.equal(sampleAtlasFrame({ ...atlas, holdLastFrame: true }, 900).visible, true)
  assert.equal(sampleAtlasFrame(atlas, 900, true).frame, 4)
  assert.equal(sampleAtlasFrame(atlas, 900, true).visible, true)
})
test('invalid atlas metadata is rejected before playback', () => {
  assert.doesNotThrow(() => validateFrameAtlas(atlas))
  assert.throws(() => validateFrameAtlas({ ...atlas, frameCount: 9 }))
  assert.throws(() => validateFrameAtlas({ ...atlas, fps: 0 }))
  assert.throws(() => validateFrameAtlas({ ...atlas, posterFrame: 8 }))
  assert.throws(() => validateFrameAtlas({ ...atlas, sequence: [] }))
  assert.throws(() => validateFrameAtlas({ ...atlas, sequence: [{ frame: 8, durationMs: 10 }] }))
  assert.throws(() => validateFrameAtlas({ ...atlas, sequence: [{ frame: 1, durationMs: 0 }] }))
})

test('authored repeated frames and unequal holds control both sampling and total duration', () => {
  const spec = { ...atlas, sequence: [{ frame: 1, durationMs: 30 }, { frame: 5, durationMs: 70 }, { frame: 1, durationMs: 20 }] }
  assert.equal(atlasPlaybackDurationMs(spec), 120)
  assert.equal(sampleAtlasFrame(spec, 29).frame, 1)
  assert.equal(sampleAtlasFrame(spec, 30).frame, 5)
  assert.equal(sampleAtlasFrame(spec, 99).frame, 5)
  assert.equal(sampleAtlasFrame(spec, 100).frame, 1)
  assert.equal(sampleAtlasFrame(spec, 120).complete, true)
  assert.equal(sampleAtlasFrame({ ...spec, loop: true }, 150).frame, 5)
})

test('hidden inter-pulse gaps and staggered layers retain their authored duration', () => {
  const spec = { ...atlas, sequence: [{ frame: 0, durationMs: 30 }, { frame: -1, durationMs: 70 }, { frame: 6, durationMs: 20 }] }
  assert.doesNotThrow(() => validateFrameAtlas(spec))
  assert.equal(sampleAtlasFrame(spec, 50).visible, false)
  assert.equal(sampleAtlasFrame(spec, 100).visible, true)
  assert.equal(sampleAtlasFrame(spec, 100).frame, 6)
  assert.equal(layeredPlaybackDurationMs({ ...spec, tracks: [{ delayMs: 33 }, { delayMs: 100 }] }), 220)
  assert.equal(atlasPlaybackTracks(atlas), atlasPlaybackTracks(atlas), 'unchanged renders retain stable default track identity')
})
test('non-square and partially filled atlases never sample an empty or out-of-grid frame', () => {
  for (const spec of [{ ...atlas, columns: 6, rows: 3, frameCount: 18 }, { ...atlas, columns: 4, rows: 4, frameCount: 9 }]) {
    validateFrameAtlas(spec)
    for (let i = 0; i < 100; i++) {
      const sample = sampleAtlasFrame(spec, i * 37)
      assert.ok(sample.frame >= 0 && sample.frame < spec.frameCount)
      assert.equal(sample.backgroundPosition, atlasFramePosition(spec, sample.frame))
    }
  }
})
test('fast-forward cleanup cancels animation and ignores a callback already queued by the browser', () => {
  const frames = [], cancelled = []; let next
  const stop = startAtlasPlayback(atlas, frame => frames.push(frame.frame), { clock: { now: () => 0, request: callback => { next = callback; return 42 }, cancel: id => cancelled.push(id) } })
  assert.deepEqual(frames, [0]); stop(); next(300)
  assert.deepEqual(cancelled, [42]); assert.deepEqual(frames, [0])
})
test('reduced-motion draws its poster once and schedules no animation callbacks', () => {
  const frames = []
  startAtlasPlayback(atlas, frame => frames.push(frame), { reducedMotion: true, delayMs: 800, clock: { now: () => 0, request: () => assert.fail('animation scheduled'), cancel() {} } })
  assert.equal(frames.length, 1); assert.equal(frames[0].frame, 4); assert.equal(frames[0].visible, true)
})
test('a looping rocket stops at target contact while its separate impact clip continues', () => {
  const frames = []; let next
  startAtlasPlayback({ ...atlas, loop: true }, frame => frames.push(frame), { durationMs: 620, clock: { now: () => 0, request: callback => { next = callback; return 1 }, cancel() {} } })
  next(600); assert.equal(frames.at(-1).visible, true)
  next(620); assert.equal(frames.at(-1).visible, false); assert.equal(frames.at(-1).complete, true)
})

test('canceling a delayed looping layer prevents its later launch from painting', () => {
  const frames = []; let next
  const stop = startAtlasPlayback({ ...atlas, loop: true }, sample => frames.push(sample), { delayMs: 400, clock: { now: () => 0, request: callback => { next = callback; return 4 }, cancel() {} } })
  assert.equal(frames.length, 1); assert.equal(frames[0].visible, false)
  stop(); next(500)
  assert.equal(frames.length, 1)
})
