import test from 'node:test'
import assert from 'node:assert/strict'
import { continuousReelPhase, planReelStops, primeReelTargets, sampleReelMotion, startReelPlayback } from '../dist/types/reels/reelMotion.js'
import { eventPresentationPlan } from '../dist/types/effects/eventPresentation.js'
import { presentEvents } from '../dist/types/timeline.js'

const oldBoard = Array.from({ length: 5 }, () => ['TEN', 'J', 'Q', 'K'])
const rawBoard = Array.from({ length: 5 }, () => ['DEVICE', 'SCATTER', 'INTEL', 'CHIP'])
const finalBoard = Array.from({ length: 5 }, () => ['WILD', 'WILD', 'WILD', 'WILD'])
const event = (sequence, type, afterBoard = rawBoard) => ({ sequence, type, beforeBoard: afterBoard, afterBoard, positions: [], reelMultipliers: [1, 1, 1, 1, 1], intelStacks: [{ reel: 1, row: 2, amount: 3 }], drops: [], refillPositions: [] })
const motion = () => ({ serial: 1, startedAtMs: 100, source: { board: oldBoard, multipliers: [1, 2, 1, 1, 1], intelStacks: [] }, hurried: false })
const visibleRows = sample => sample.rows.filter(row => row.slot + sample.fraction >= -1e-8 && row.slot + sample.fraction < 4 - 1e-8)

test('a waiting reel travels continuously across rows without selecting or auto-landing an outcome', () => {
  const waiting = motion()
  assert.ok(continuousReelPhase(0, 100) < 0, 'windup first lifts the existing column')
  assert.equal(continuousReelPhase(4, 100), 0, 'later columns have not started yet')
  assert.ok(Math.abs(continuousReelPhase(0, 1_037) - continuousReelPhase(0, 1_000) - 1) < 1e-10)
  for (const elapsed of [0, 100, 250, 500, 10_000, 3_600_000]) {
    const sample = sampleReelMotion(waiting, 2, elapsed)
    assert.equal(sample.complete, false); assert.equal(sample.landed, false)
    assert.ok(sample.rows.every(row => !row.isTarget && oldBoard[2].includes(row.symbol)))
  }
})

test('fast and slow replies retain the original continuous phase before each target splice', () => {
  for (const latency of [0, 40, 500, 3_000, 60_000]) {
    const moving = primeReelTargets(motion(), [event(0, 'reels-settled')], 100 + latency, false)
    for (const stop of moving.stops) {
      assert.ok(stop.spliceMs >= latency + stop.reel * 50)
      assert.ok(stop.spliceMs >= 320 + stop.reel * 50)
      const before = sampleReelMotion(moving, stop.reel, stop.spliceMs - .00001)
      const after = sampleReelMotion(moving, stop.reel, stop.spliceMs + .00001)
      assert.ok(Math.abs(before.phase - after.phase) < .00001)
      assert.ok(stop.contactMs > stop.spliceMs && stop.endMs > stop.contactMs)
      if (stop.reel) assert.ok(stop.contactMs > moving.stops[stop.reel - 1].contactMs)
    }
  }
})

test('server targets enter as one upstream segment and finish in exact row order, without global early reveal', () => {
  const moving = primeReelTargets(motion(), [event(0, 'reels-settled'), event(1, 'wilds-added', finalBoard)], 180, false)
  assert.equal(moving.target.board, rawBoard, 'the later gadget result is not a reel target')
  for (const stop of moving.stops) {
    const early = sampleReelMotion(moving, stop.reel, stop.spliceMs)
    assert.ok(!early.rows.some(row => row.isTarget), 'padding keeps the target segment off screen at splice')
    const end = sampleReelMotion(moving, stop.reel, stop.endMs)
    assert.deepEqual(visibleRows(end).map(row => row.symbol), rawBoard[stop.reel])
    assert.equal(end.complete, true); assert.equal(end.visible, false)
  }
  const first = moving.stops[0]
  const midway = sampleReelMotion(moving, 0, first.contactMs - 70)
  assert.ok(midway.rows.some(row => row.isTarget) && midway.rows.some(row => !row.isTarget), 'incoming symbols share the moving strip with departing artwork')
  assert.equal(sampleReelMotion(moving, 0, first.contactMs).landed, true)
  assert.equal(sampleReelMotion(moving, 4, first.contactMs).landed, false)
})

test('hurry and reduced motion reveal no invented target before reply and settle the exact target after it', () => {
  for (const mode of ['hurry', 'reduced']) {
    const waiting = { ...motion(), hurried: mode === 'hurry' }
    const before = sampleReelMotion(waiting, 1, 700, mode === 'reduced')
    assert.equal(before.landed, false); assert.equal(before.complete, false); assert.equal(before.visible, false)
    const ready = primeReelTargets(waiting, [event(0, 'reels-settled')], 800, waiting.hurried)
    const after = sampleReelMotion(ready, 1, 700, mode === 'reduced')
    assert.equal(after.complete, true)
    assert.deepEqual(visibleRows(after).map(row => row.symbol), rawBoard[1])
  }
})

test('target Intel stack and fresh ways come from the landed snapshot while old filler retains its own artwork', () => {
  const moving = primeReelTargets(motion(), [event(0, 'reels-settled')], 150, false)
  const end = sampleReelMotion(moving, 1, moving.stops[1].endMs)
  assert.equal(visibleRows(end)[2].intelAmount, 3)
  assert.ok(visibleRows(end).every(row => row.ways === 1))
  const before = sampleReelMotion(moving, 1, 0)
  assert.ok(before.rows.every(row => row.ways === 2))
})

test('clock continuation uses its original phase after a stalled frame and cancellation guards an already queued callback', () => {
  let callback, canceled, now = 100
  const elapsed = []
  const stop = startReelPlayback(100, value => { elapsed.push(value); return true }, { now: () => now, request: cb => { callback = cb; return 7 }, cancel: id => { canceled = id } })
  now = 8_100; callback(now)
  assert.deepEqual(elapsed, [0, 8_000])
  stop(); callback(9_100)
  assert.equal(canceled, 7); assert.deepEqual(elapsed, [0, 8_000])
})

test('late-reply presentation gates gadgets until the last column return using the same request-origin clock', async () => {
  const moving = primeReelTargets(motion(), [event(0, 'reels-settled')], 3_100, false)
  const events = [event(0, 'reels-settled'), event(1, 'gadget-activated')]
  const plan = eventPresentationPlan(events[0], {}, { reelMotion: moving })
  let now = 3_100
  const calls = [], waits = []
  await presentEvents(events, { begin(e) { calls.push([e.type, now]) }, mark(_e, mark) { calls.push([mark.type, now]) }, commit() {}, finish() {} },
    { signal: new AbortController().signal, fastForward: () => false, reducedMotion: () => false, now: () => now },
    async ms => { waits.push(ms); now += ms }, e => e.sequence === 0 ? plan : { ...plan, clockOriginMs: undefined, marks: [], commitMs: 0, durationMs: 0 })
  const gadget = calls.find(call => call[0] === 'gadget-activated')
  assert.ok(Math.abs(gadget[1] - (moving.startedAtMs + moving.stops[4].endMs)) < .00001)
  assert.ok(waits[0] < 1_000, 'the already elapsed network wait is not waited a second time')
  assert.equal(calls.filter(call => call[0] === 'reel-landed').length, 5)
})

test('a frame stall consumes elapsed landing time instead of adding another nominal delay', async () => {
  let now = 0, first = true
  const waits = []
  const plan = { durationMs: 800, commitMs: 800, marks: [{ type: 'reel-landed', reel: 0, atMs: 400 }, { type: 'reel-landed', reel: 1, atMs: 500 }] }
  await presentEvents([event(0, 'reels-settled')], { begin() {}, mark() {}, commit() {}, finish() {} },
    { signal: new AbortController().signal, fastForward: () => false, reducedMotion: () => false, now: () => now },
    async ms => { waits.push(ms); now += ms; if (first) { now += 250; first = false } }, () => plan)
  assert.deepEqual(waits, [400, 0, 150, 0]); assert.equal(now, 800)
})
