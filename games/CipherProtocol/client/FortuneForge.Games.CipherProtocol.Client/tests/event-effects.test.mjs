import test from 'node:test'
import assert from 'node:assert/strict'
import { departedCollectionPositions, eventPresentationPlan } from '../dist/types/effects/eventPresentation.js'

const atlas = (frameCount, fps) => ({ source: 'unused-unit-test-art', columns: frameCount, rows: 1, frameCount, fps, posterFrame: 0, loop: false, holdLastFrame: false, aspectRatio: 1 })
const registry = { 'drone-impact': atlas(9, 15), 'emp-strike': atlas(18, 30), 'emp-loop': atlas(11, 30), 'hacker-split': atlas(16, 20), 'laser-removal': atlas(16, 20), 'decoy-copy': atlas(16, 20) }
const board = Array.from({ length: 5 }, () => ['TEN', 'J', 'Q', 'K'])
const event = (type, gadget, elite, positions) => ({ sequence: 0, type, gadget, elite, positions, beforeBoard: board, afterBoard: board, reelMultipliers: [1, 1, 1, 1, 1], intelStacks: [], drops: [], refillPositions: [] })

for (const elite of [false, true]) {
  const cells = count => Array.from({ length: count }, (_, i) => ({ reel: Math.floor(i / 4), row: i % 4 }))
  for (const [gadget, type, expected, count] of [
    ['EMP', 'wilds-added', 'emp-strike', elite ? 8 : 4],
    ['DRONE', 'wilds-added', 'drone-impact', elite ? 4 : 2],
    ['HACKER', 'ways-expanded', 'hacker-split', 4],
    ['LASER', 'symbols-removed', 'laser-removal', elite ? 6 : 3],
    ['DECOY', 'wilds-copied', 'decoy-copy', elite ? 6 : 3],
  ]) test(`${elite ? 'Elite' : 'normal'} ${gadget} maps its authoritative cells to the correct raster family`, () => {
    const positions = cells(count), plan = eventPresentationPlan(event(type, gadget, elite, positions), registry)
    assert.ok(plan.rasters.includes(expected))
    assert.deepEqual(plan.columns, [...new Set(positions.map(p => p.reel))])
    if (gadget === 'DRONE') {
      assert.deepEqual(plan.projectileTargets.map(target => target.position), positions)
      assert.ok(plan.commitMs > plan.projectileTargets.at(-1).contactMs)
      assert.ok(plan.durationMs >= plan.projectileTargets.at(-1).contactMs + 600)
      if (elite) assert.ok(plan.durationMs >= 1_610)
    }
  })
}
test('empty effect targets create no projectile, column or raster target fallback', () => {
  for (const [gadget, type] of [['EMP', 'wilds-added'], ['DRONE', 'wilds-added'], ['HACKER', 'ways-expanded'], ['LASER', 'symbols-removed'], ['DECOY', 'wilds-copied']]) {
    const plan = eventPresentationPlan(event(type, gadget, true, []), registry)
    assert.deepEqual(plan.projectileTargets, []); assert.deepEqual(plan.columns, []); assert.deepEqual(plan.rasters, [])
  }
})
test('longer replacement artwork moves the board commit rather than being cut at an old fixed percentage', () => {
  const plan = eventPresentationPlan(event('symbols-removed', 'LASER', true, [{ reel: 1, row: 2 }]), { ...registry, 'laser-removal': atlas(16, 10) })
  assert.ok(plan.commitMs >= 1_600)
  assert.ok(plan.durationMs > plan.commitMs)
})

test('normal Intel throws after the authored lead and collected glyphs stay departed until authoritative gravity', () => {
  const intel = event('intel-collected', 'DRONE', false, [{ reel: 1, row: 2 }])
  const chip = { ...event('chip-upgraded', 'DRONE', true, [{ reel: 2, row: 1 }]), sequence: 1 }
  const drop = { ...event('symbols-dropped', undefined, false, []), sequence: 2 }
  const events = [intel, chip, drop]
  const plan = eventPresentationPlan(intel, { 'intel-collection': atlas(7, 14) })
  assert.equal(plan.collectionPulseMs, 150)
  assert.equal(plan.motionMs, 240)
  assert.equal(plan.commitMs, 390)
  assert.ok(!plan.rasters.includes('intel-collection'), 'normal paper throws do not fabricate the separate Intel win clip')
  assert.deepEqual(departedCollectionPositions(events, intel, false), [])
  assert.deepEqual(departedCollectionPositions(events, chip, false), intel.positions)
  assert.deepEqual(departedCollectionPositions(events, drop, false), [...intel.positions, ...chip.positions])
  assert.deepEqual(departedCollectionPositions(events, drop, true), [])
})

test('authoritative entry charge drives every exact stacked Intel arrival, including capped overflow', () => {
  const intel = { ...event('intel-collected', 'DECOY', true, [{ reel: 2, row: 1 }]), reel: 2, charge: 3, intelStacks: [{ reel: 2, row: 1, amount: 3 }] }
  const gadgets = Array.from({ length: 5 }, () => ({ kind: null, charge: 0, elite: false }))
  gadgets[2] = { kind: 'DECOY', charge: 2, elite: true }
  const plan = eventPresentationPlan(intel, {}, { gadgets })
  assert.equal(plan.initialCharge, 2)
  assert.deepEqual(plan.intelFlights.map(flight => [flight.launchMs, flight.arrivalMs, flight.charge]), [[150, 390, 3], [480, 720, 3], [810, 1050, 3]])
  assert.equal(plan.commitMs, 1050); assert.equal(plan.durationMs, 1170)
  assert.deepEqual(plan.marks.map(mark => mark.type), ['intel-launched', 'intel-arrived', 'intel-launched', 'intel-arrived', 'intel-launched', 'intel-arrived'])
  const legacy = eventPresentationPlan(intel, {})
  assert.equal(legacy.initialChargeKnown, false); assert.deepEqual(legacy.intelFlights, []); assert.deepEqual(legacy.marks, [])
})

test('Wild blast artwork belongs only to authoritative winning Wild cells', () => {
  const target = [{ reel: 2, row: 1 }]
  const added = event('wilds-added', 'DRONE', false, target)
  assert.ok(!eventPresentationPlan(added, {}).rasters.includes('wild-explosion'))
  const win = { ...event('win-evaluated', undefined, false, target), amountCents: 100, afterBoard: board.map(reel => [...reel]) }
  assert.ok(!eventPresentationPlan(win, {}).rasters.includes('wild-explosion'))
  win.afterBoard[2][1] = 'WILD'
  assert.ok(eventPresentationPlan(win, {}).rasters.includes('wild-explosion'))
  assert.ok(eventPresentationPlan(win, {}).rasters.includes('wild-burst'))
})
