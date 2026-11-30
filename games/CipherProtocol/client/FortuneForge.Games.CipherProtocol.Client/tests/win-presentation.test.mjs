import test from 'node:test'
import assert from 'node:assert/strict'
import { buildCabinetWinPlan, sampleTotalWinCounter, sampleWinCounter, winPresentationDuration } from '../dist/types/winPresentation.js'

const event = (amountCents, type = 'win-evaluated') => ({ type, amountCents, positions: [{ reel: 0, row: 0 }] })
test('ordinary ways present server credited amounts without inventing a central count or multiplying rates', () => {
  const plan = buildCabinetWinPlan(event(135), { wagerCents: 100, winningWays: [{ amountCents: 100, ways: 8, rate: 999, positions: [] }, { amountCents: 35, ways: 2, rate: 999, positions: [] }] })
  assert.equal(plan.banner, null)
  assert.deepEqual(plan.wayGroups.map(group => group.amountCents), [100, 35])
  assert.deepEqual(plan.wayGroups.map(group => group.atMs), [0, 200])
  assert.equal(winPresentationDuration(plan), 1320)
  assert.equal(buildCabinetWinPlan(event(0)), undefined)
})
test('counted wins end on exact integer cents and manual tiers hold after the count', () => {
  const plan = buildCabinetWinPlan(event(10357), { wagerCents: 100 })
  assert.equal(plan.banner.tier, 'epic')
  assert.equal(plan.banner.manual, true)
  const start = plan.banner.atMs
  assert.equal(sampleWinCounter(plan, start).amountCents, 0)
  assert.equal(sampleWinCounter(plan, start + 5000).amountCents, 5178)
  assert.equal(sampleWinCounter(plan, start + 10000).amountCents, 10357)
  assert.equal(sampleWinCounter(plan, start + 1e8).amountCents, 10357)
  assert.equal(sampleWinCounter(plan, start + 20, true).amountCents, 10357)
})
test('max event gets the single final banner after the spin ways and uses the supplied paid-round total', () => {
  const spin = buildCabinetWinPlan(event(50000), { wagerCents: 100, maxPending: true })
  assert.equal(spin.banner, null)
  const max = buildCabinetWinPlan(event(1500000, 'max-win'), { wagerCents: 100 })
  assert.equal(max.waysMs, 0)
  assert.equal(max.banner.tier, 'max')
  assert.equal(max.amountCents, 1500000)
  assert.equal(max.banner.manual, true)
})
test('legacy reply without itemized ways shows only its authoritative amount and no fictional way count', () => {
  const plan = buildCabinetWinPlan(event(150))
  assert.equal(plan.wayGroups[0].ways, undefined)
  assert.equal(plan.wayGroups[0].amountCents, 150)
  assert.equal(plan.banner, null)
})

test('bonus total counter has its authored lead and reaches the supplied paid-round endpoint without another award calculation', () => {
  assert.equal(sampleTotalWinCounter(123456, 349).amountCents, 0)
  assert.equal(sampleTotalWinCounter(123456, 350).amountCents, 0)
  assert.equal(sampleTotalWinCounter(123456, 2250).amountCents, 123456)
  assert.equal(sampleTotalWinCounter(123456, 50000).amountCents, 123456)
  assert.equal(sampleTotalWinCounter(123456, 351, true).amountCents, 123456)
})
