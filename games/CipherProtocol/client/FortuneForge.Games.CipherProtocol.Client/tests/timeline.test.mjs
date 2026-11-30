import test from 'node:test'
import assert from 'node:assert/strict'
import { presentEvents } from '../dist/types/timeline.js'
import { eventPresentationPlan } from '../dist/types/effects/eventPresentation.js'

const board = Array.from({ length: 5 }, () => ['TEN', 'J', 'Q', 'K'])
const makeEvent = (sequence, type) => ({ sequence, type, beforeBoard: board, afterBoard: board, positions: [], intelStacks: [], drops: [], refillPositions: [], reelMultipliers: [1, 1, 1, 1, 1] })
const control = (abort = new AbortController()) => ({ signal: abort.signal, fastForward: () => false, reducedMotion: () => false, now: () => 0 })
test('a board effect commits and finishes before the following win event starts', async () => {
  const calls = [], events = [makeEvent(0, 'wilds-added'), makeEvent(1, 'win-evaluated')]
  await presentEvents(events, { begin: e => calls.push(`begin:${e.sequence}`), commit: e => calls.push(`commit:${e.sequence}`), finish: e => calls.push(`finish:${e.sequence}`) }, control(), async () => {})
  assert.deepEqual(calls, ['begin:0', 'commit:0', 'finish:0', 'begin:1', 'commit:1', 'finish:1'])
})
test('aborting a removed component prevents subsequent display commits', async () => {
  const abort = new AbortController(), calls = []
  const complete = await presentEvents([makeEvent(0, 'wilds-added'), makeEvent(1, 'win-evaluated')], {
    begin: e => calls.push(e.sequence), commit: () => assert.fail('commit after abort'), finish: () => assert.fail('finish after abort'),
  }, control(abort), async () => { abort.abort() })
  assert.equal(complete, false); assert.deepEqual(calls, [0])
})
test('fast-forward and reduced motion still commit every server event in order', async () => {
  for (const mode of ['fastForward', 'reducedMotion']) {
    const committed = [], controls = { ...control(), [mode]: () => true }
    await presentEvents([makeEvent(0, 'intel-collected'), makeEvent(1, 'wilds-added'), makeEvent(2, 'win-evaluated')], {
      begin() {}, commit: e => committed.push(e.sequence), finish() {},
    }, controls)
    assert.deepEqual(committed, [0, 1, 2])
  }
})
test('special collection and gravity finish before the gadget effect and payout', async () => {
  const order = []
  const events = ['specials-collected', 'symbols-dropped', 'gadget-activated', 'wilds-added', 'gadget-hidden', 'win-evaluated'].map((type, i) => makeEvent(i, type))
  await presentEvents(events, { begin: e => order.push(`begin:${e.type}`), commit: e => order.push(`commit:${e.type}`), finish: e => order.push(`finish:${e.type}`) }, control(), async () => {})
  assert.ok(order.indexOf('finish:symbols-dropped') < order.indexOf('begin:gadget-activated'))
  assert.ok(order.indexOf('finish:gadget-hidden') < order.indexOf('begin:win-evaluated'))
})

test('the queue uses the injected raster clip boundary before committing the server board', async () => {
  const calls = [], event = { ...makeEvent(0, 'symbols-removed'), positions: [{ reel: 2, row: 1 }], gadget: 'LASER' }
  const registry = { 'laser-removal': { columns: 4, rows: 4, frameCount: 16, fps: 10, loop: false, holdLastFrame: false, posterFrame: 0 } }
  await presentEvents([event], { begin: () => calls.push('begin'), commit: () => calls.push('commit'), finish: () => calls.push('finish') }, control(),
    async ms => { calls.push(`wait:${ms}`) }, event => eventPresentationPlan(event, registry))
  assert.deepEqual(calls, ['begin', 'wait:1980', 'commit', 'wait:250', 'finish'])
})

test('per-paper marks precede the final server snapshot and a manual win hold blocks the following event', async () => {
  const order = [], intel = { ...makeEvent(0, 'intel-collected'), reel: 0, charge: 2, positions: [{ reel: 0, row: 1 }], intelStacks: [{ reel: 0, row: 1, amount: 2 }] }
  const win = { ...makeEvent(1, 'win-evaluated'), amountCents: 10_000, positions: [{ reel: 0, row: 0 }] }
  const plans = event => eventPresentationPlan(event, {}, { wagerCents: 100, gadgets: Array.from({ length: 5 }, () => ({ kind: null, charge: 0, elite: false })) })
  let continueWin
  const playing = presentEvents([intel, win, makeEvent(2, 'bonus-ended')], {
    begin: event => order.push(`begin:${event.sequence}`), mark: (_event, mark) => order.push(mark.type), commit: event => order.push(`commit:${event.sequence}`), finish: event => order.push(`finish:${event.sequence}`),
    hold: (_event, plan) => plan.win?.banner?.manual ? new Promise(resolve => { order.push('held'); continueWin = resolve }) : Promise.resolve(),
  }, control(), async () => {}, plans)
  await new Promise(resolve => setImmediate(resolve))
  assert.ok(order.indexOf('intel-arrived') < order.indexOf('commit:0'))
  assert.ok(order.includes('held')); assert.ok(!order.includes('begin:2'))
  continueWin(); await playing
  assert.ok(order.indexOf('finish:1') < order.indexOf('begin:2'))
})
