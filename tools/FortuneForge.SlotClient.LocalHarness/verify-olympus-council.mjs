import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = 'http://127.0.0.1:5180/fixture/olympus'
const patron = process.argv[2] ?? 'poseidon'
assert.ok(['zeus', 'poseidon', 'hades'].includes(patron))
const name = patron[0].toUpperCase() + patron.slice(1)
const output = fileURLToPath(new URL(`../../artifacts/client-verification/browser/olympus-council/${patron === 'poseidon' ? '' : patron + '/'}`, import.meta.url))
mkdirSync(output, { recursive: true })
const health = await fetch(`${root}/__fixture/health`).then(reply => reply.json())
assert.ok(health.localOnly && health.productionEngine && health.testFundsOnly && health.projectId.startsWith('demo-slot-client-'))
const browser = await chromium.launch({ headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1050 }, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const replies = []
  const wallet = () => page.request.get(`${root}/__fixture/wallet`).then(reply => reply.json())
  const state = () => page.request.get(`${root}/api/slots/state?gameId=gods-of-olympus-v1`).then(reply => reply.json())
  const before = await wallet()
  await page.goto('http://127.0.0.1:5180/review.html?game=olympus', { waitUntil: 'domcontentloaded' })
  const spin = page.getByRole('button', { name: 'Spin the reels', exact: true })
  await expect(spin).toBeEnabled({ timeout: 30000 })
  const dismiss = async () => {
    const continueButton = page.getByRole('dialog').getByRole('button', { name: 'Continue', exact: true })
    if (await continueButton.isVisible()) await continueButton.click()
  }
  async function settledSpin() {
    await page.waitForTimeout(700)
    await expect(spin).toBeEnabled()
    const response = page.waitForResponse(reply => reply.url().includes('/api/slots/prepared-spins') && reply.request().method() === 'POST')
    await spin.click()
    const reply = await response
    assert.ok(reply.ok(), `Paid implementation refused a test spin: ${reply.status()} ${await reply.text()}`)
    const result = await reply.json()
    replies.push(result)
    await page.waitForFunction(() => !document.querySelector('[data-game-busy]'), { timeout: 20000 })
    await expect(page.getByRole('alert')).toHaveCount(0)
    return result
  }
  await page.screenshot({ path: `${output}/desktop.png`, fullPage: true })
  await page.getByRole('button', { name: 'How to win', exact: true }).click()
  await expect(page.getByRole('heading', { name: /Earn your place/ })).toBeVisible()
  await page.screenshot({ path: `${output}/guide-desktop.png`, fullPage: true })
  await page.keyboard.press('Escape')
  let current = await state()
  let paid = 0
  while (current.divine.remaining === 0 && paid < current.councilRules.chargeTarget) {
    await settledSpin(); paid++
    current = await state()
    if (current.divine.remaining > 0) await page.screenshot({ path: `${output}/bonus-entry.png`, fullPage: true })
    await dismiss()
  }
  assert.ok(current.divine.remaining > 0, 'The production spark meter must naturally earn the Council.')
  const lockedWager = current.divine.wagerPoints
  await expect(spin).toBeDisabled()
  await page.getByRole('button', { name: `Choose ${name}`, exact: true }).click()
  await page.screenshot({ path: `${output}/patron-selection.png`, fullPage: true })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.waitForTimeout(700)
  const firstReply = page.waitForResponse(reply => reply.url().includes('/api/slots/prepared-spins') && reply.request().method() === 'POST')
  await spin.click()
  const first = await (await firstReply).json(); replies.push(first)
  assert.ok(first.isFreeSpin && first.olympusTumble.divine.power.god === patron)
  await expect(page.locator('.olympus-game')).toHaveAttribute('data-effect', patron)
  await page.screenshot({ path: `${output}/${patron}-power.png`, fullPage: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForFunction(() => !document.querySelector('[data-game-busy]'))
  await dismiss()

  // Lose one genuine settled bonus reply. Recovery must replay the same intent once.
  const attempts = []
  let lost = false
  await page.route('**/fixture/olympus/api/slots/prepared-spins', async route => {
    attempts.push({ operation: route.request().headers()['idempotency-key'], body: route.request().postData() })
    if (!lost) { lost = true; const settled = await route.fetch(); assert.ok(settled.ok()); replies.push(await settled.json()); await route.abort('failed') }
    else await route.continue()
  })
  await page.waitForTimeout(700)
  await spin.click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.getByRole('button', { name: 'Reconnect / recover', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.waitForFunction(() => !document.querySelector('[data-game-busy]'))
  await dismiss()
  assert.equal(attempts.length, 2)
  assert.deepEqual(attempts[1], attempts[0])
  await page.unroute('**/fixture/olympus/api/slots/prepared-spins')
  current = await state()
  while (current.divine.remaining > 0) {
    await settledSpin()
    current = await state()
    if (current.divine.remaining === 0) await page.screenshot({ path: `${output}/bonus-complete.png`, fullPage: true })
    await dismiss()
  }
  assert.ok(current.divine.awardedPoints >= lockedWager * current.councilRules.promiseMultiplier)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: `${output}/mobile.png`, fullPage: true })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  await page.getByRole('button', { name: 'How to win', exact: true }).click()
  await page.screenshot({ path: `${output}/guide-mobile.png`, fullPage: true })
  const after = await wallet()
  const newSettlements = after.settlements.slice(before.settlements.length)
  assert.equal(newSettlements.length, replies.length)
  assert.equal(new Set(newSettlements.map(entry => entry.request.operationId)).size, newSettlements.length)
  assert.equal(after.balanceCents, before.balanceCents + newSettlements.reduce((sum, entry) => sum - entry.request.wagerCents + entry.request.payoutCents, 0))
  assert.ok(newSettlements.filter(entry => entry.request.wagerCents === 0).every(entry => !entry.request.spendLegacyFreeGame))
  assert.deepEqual(errors, [])
  const report = { productionEngine: true, testFundsOnly: true, forcedOutcomes: false, paidSpins: paid,
    bonusSpins: replies.filter(reply => reply.isFreeSpin).length, patron: current.divine.god,
    lockedWagerPoints: lockedWager, bonusAwardedPoints: current.divine.awardedPoints,
    multiplier: current.divine.multiplier, exactlyOnceBonusRecovery: true, newSettlements: newSettlements.length,
    browserErrors: errors, finalWalletCents: after.balanceCents }
  writeFileSync(`${output}/verification.json`, JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify(report))
} finally { await browser.close() }
