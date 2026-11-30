import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { departedCollectionPositions, eventPresentationPlan, gravityHiddenPositions, isStagedLaserRemoval, planPresentationEvents } from '../dist/types/effects/eventPresentation.js'
import { presentEvents } from '../dist/types/timeline.js'

const before = [['WILD', 'TEN', 'RADIO', 'TEN'], ['A', 'SCATTER', 'DEVICE', 'K'], ...Array.from({ length: 3 }, () => ['K', 'A', 'RADIO', 'DEVICE'])]
const after = [['K', 'J', 'WILD', 'RADIO'], ...before.slice(1)]
const positions = [{ reel: 0, row: 1 }, { reel: 0, row: 3 }]
const makeEvent = (sequence, type, extra = {}) => ({ sequence, type, gadget: 'LASER', reel: 0, elite: false, beforeBoard: before, afterBoard: before, positions: [], drops: [], refillPositions: [], intelStacks: [], reelMultipliers: [1, 1, 1, 1, 1], ...extra })
const removal = makeEvent(1, 'symbols-removed', { positions })
const gravity = makeEvent(2, 'symbols-dropped', { afterBoard: after,
  drops: [{ reel: 0, fromRow: 0, toRow: 2, symbol: 'WILD' }, { reel: 0, fromRow: 2, toRow: 3, symbol: 'RADIO' }],
  refillPositions: [{ reel: 0, row: 0 }, { reel: 0, row: 1 }] })
const registry = { 'laser-removal': { columns: 4, rows: 4, frameCount: 16, fps: 10, posterFrame: 0, loop: false, holdLastFrame: false } }

test('staged Laser is recognized from its adjacent authoritative event pair, while legacy in-place replies stay independent', () => {
  assert.equal(isStagedLaserRemoval(removal, gravity), true)
  assert.equal(isStagedLaserRemoval({ ...removal, elite: true }, { ...gravity, elite: true }), true)
  const legacy = { ...removal, afterBoard: before.map((reel, index) => index ? reel : ['WILD', 'K', 'RADIO', 'Q']) }
  assert.equal(isStagedLaserRemoval(legacy, gravity), false)
  for (const next of [undefined, { ...gravity, type: 'gadget-hidden' }, { ...gravity, gadget: 'EMP' }, { ...gravity, reel: 1 }, { ...gravity, elite: true }, { ...gravity, beforeBoard: after }])
    assert.equal(isStagedLaserRemoval(removal, next), false)
})

test('removed glyphs stay absent between the staged removal and gravity commit, without leaking into later effects', () => {
  const events = [removal, gravity, makeEvent(3, 'wilds-copied', { gadget: 'DECOY', beforeBoard: after, afterBoard: after })]
  assert.deepEqual(departedCollectionPositions(events, removal, false), [])
  assert.deepEqual(departedCollectionPositions(events, removal, true), positions)
  assert.deepEqual(departedCollectionPositions(events, gravity, false), positions)
  assert.deepEqual(departedCollectionPositions(events, gravity, true), [])
  assert.deepEqual(departedCollectionPositions(events, events[2], false), [])
  assert.deepEqual(departedCollectionPositions([removal], removal, true), [], 'an unpaired old event does not leave holes')
})

test('gravity conceals only moving sources and declared refill cells, preserving stationary symbols including specials', () => {
  assert.deepEqual(gravityHiddenPositions(gravity), [{ reel: 0, row: 0 }, { reel: 0, row: 2 }, { reel: 0, row: 1 }])
  assert.ok(!gravityHiddenPositions(gravity).some(cell => cell.reel === 1), 'the stationary Scatter and paying survivors remain visible')
  assert.deepEqual(gravityHiddenPositions({ ...gravity, drops: [{ reel: 1, fromRow: 2, toRow: 2, symbol: 'DEVICE' }], refillPositions: [] }), [])
})

test('quick staged vanish preserves the complete removal artwork before the separate fall, and legacy timing remains intact', () => {
  const plans = planPresentationEvents([removal, gravity], registry, {})
  const staged = plans.get(1), fall = plans.get(2), old = eventPresentationPlan(removal, registry)
  assert.equal(staged.motionMs, 160)
  assert.ok(staged.commitMs >= staged.effectStartMs + 1_600, 'the full authored sheet completes before gravity starts')
  assert.equal(staged.durationMs, staged.commitMs)
  assert.equal(fall.motionMs, 415); assert.equal(fall.commitMs, 415); assert.equal(fall.durationMs, 415)
  assert.equal(old.motionMs, 1_600); assert.equal(old.durationMs - old.commitMs, 250)
  const ordinaryDrop = eventPresentationPlan({ ...gravity, gadget: undefined }, registry)
  assert.equal(ordinaryDrop.motionMs, 580); assert.equal(ordinaryDrop.commitMs, 630)
})

test('the queue finishes Laser removal and real gravity before the next gadget, including skip and reduced motion', async () => {
  const events = [makeEvent(0, 'gadget-activated'), removal, gravity, makeEvent(3, 'gadget-hidden', { beforeBoard: after, afterBoard: after }),
    makeEvent(4, 'wilds-copied', { gadget: 'DECOY', beforeBoard: after, afterBoard: after })]
  const plans = planPresentationEvents(events, registry, {})
  for (const mode of ['normal', 'fastForward', 'reducedMotion']) {
    let now = 0, displayed = before
    const order = []
    await presentEvents(events, {
      begin(e) { order.push(`begin:${e.type}`); if (e.type === 'wilds-copied') assert.deepEqual(displayed, after) },
      commit(e) { displayed = e.afterBoard; order.push(`commit:${e.type}`) }, finish(e) { order.push(`finish:${e.type}`) },
    }, { signal: new AbortController().signal, fastForward: () => mode === 'fastForward', reducedMotion: () => mode === 'reducedMotion', now: () => now },
      async ms => { if (mode === 'normal') now += ms }, e => plans.get(e.sequence))
    assert.ok(order.indexOf('finish:symbols-removed') < order.indexOf('begin:symbols-dropped'))
    assert.ok(order.indexOf('finish:symbols-dropped') < order.indexOf('begin:wilds-copied'))
    assert.deepEqual(displayed, after)
  }
})

test('the production View hides removed/moving glyphs and renders only server-defined Laser fall paths and refills', async () => {
  const server = await createServer({ configFile: false, root: fileURLToPath(new URL('..', import.meta.url)), server: { middlewareMode: true, hmr: false }, appType: 'custom' })
  try {
    const { CipherProtocolView } = await server.ssrLoadModule('/src/CipherProtocolView.tsx')
    const plans = planPresentationEvents([removal, gravity], registry, {})
    const c = { frame: { event: gravity, committed: false, plan: plans.get(2) }, board: before, outcome: { events: [removal, gravity], wagerCents: 100 },
      gadgets: Array.from({ length: 5 }, () => ({ kind: null, charge: 0, elite: false })), multipliers: [1, 1, 1, 1, 1], intelStacks: [],
      reducedMotion: false, bonusRemaining: null, banned: [], win: 0, busy: true, requesting: false, session: null, status: 'loading' }
    const render = () => renderToStaticMarkup(createElement(CipherProtocolView, { controller: c }))
    const cellClass = (html, reel, row) => html.match(new RegExp(`class="([^"]*)" data-reel="${reel}" data-row="${row}"`))?.[1]
    const falling = render()
    for (const row of [0, 1, 2, 3]) assert.match(cellClass(falling, 0, row), /cp-cell--departed/)
    assert.doesNotMatch(cellClass(falling, 1, 1), /cp-cell--departed/, 'a stationary Scatter is not inferred to be removed')
    assert.doesNotMatch(cellClass(falling, 1, 2), /cp-cell--departed/, 'a stationary paid symbol remains visible')
    assert.equal((falling.match(/data-drop-source=/g) ?? []).length, 2)
    assert.equal((falling.match(/data-refill-target=/g) ?? []).length, 2)
    assert.equal((falling.match(/dur="0\.415s"/g) ?? []).length, 4)
    assert.match(falling, /data-drop-source="0:0" data-drop-target="0:2"/)
    c.frame.committed = true; c.board = after
    const landed = render()
    assert.doesNotMatch(landed, /cp-cell--departed|data-drop-source=|data-refill-target=/)
  } finally { await server.close() }
})
