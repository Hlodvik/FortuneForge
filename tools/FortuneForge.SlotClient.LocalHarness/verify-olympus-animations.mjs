import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const fixture = 'http://127.0.0.1:5180/fixture/olympus'
const mobile = process.argv.includes('--mobile')
const output = fileURLToPath(new URL(`../../artifacts/client-verification/browser/olympus-animations/${mobile ? 'mobile/' : ''}`, import.meta.url))
mkdirSync(output, { recursive: true })
const health = await fetch(`${fixture}/__fixture/health`).then(reply => reply.json())
assert.ok(health.localOnly && health.productionEngine && health.testFundsOnly && health.projectId.startsWith('demo-slot-client-'))
const browser = await chromium.launch({ headless: true })
try {
  const page = await browser.newPage({ viewport: mobile ? { width: 390, height: 844 } : { width: 1360, height: 950 }, reducedMotion: 'no-preference' })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const wallet = () => page.request.get(`${fixture}/__fixture/wallet`).then(reply => reply.json())
  const state = () => page.request.get(`${fixture}/api/slots/state?gameId=gods-of-olympus-v1`).then(reply => reply.json())
  const before = await wallet()
  await page.goto('http://127.0.0.1:5180/review.html?game=olympus', { waitUntil: 'domcontentloaded' })
  const game = page.locator('.olympus-game')
  const spin = page.getByRole('button', { name: 'Spin the reels', exact: true })
  const observed = { symbolPulse: false, floatingPrize: false, multiplierFlights: false, winCountUp: false, skipExact: false }
  let rounds = 0
  for (; rounds < 95 && !Object.values(observed).every(Boolean); rounds++) {
    const progress = await state()
    if (progress.divine.remaining > 0 && !progress.divine.god) await page.getByRole('button', { name: 'Choose Zeus', exact: true }).click()
    await page.waitForTimeout(700)
    await expect(spin).toBeEnabled({ timeout: 20000 })
    const pending = page.waitForResponse(reply => reply.url().includes('/api/slots/prepared-spins') && reply.request().method() === 'POST')
    await spin.click()
    const response = await pending
    assert.ok(response.ok(), `Production spin failed: ${response.status()} ${await response.text()}`)
    const result = await response.json()
    if (!observed.symbolPulse && result.olympusTumble?.steps.length) {
      await expect(game).toHaveAttribute('data-phase', 'win', { timeout: 20000 })
      await page.waitForTimeout(120)
      const symbol = page.locator('.gods-tumble__cell--award').first()
      const pulse = await symbol.evaluate(element => ({
        transform: getComputedStyle(element.querySelector('img')).transform,
        animation: getComputedStyle(element.querySelector('img')).animationName,
        frame: getComputedStyle(element, '::after').animationName,
      }))
      assert.match(pulse.animation, /olympus-reference-prize/)
      assert.match(pulse.frame, /olympus-reference-win-frame/)
      assert.notEqual(pulse.transform, 'none')
      observed.symbolPulse = true
      observed.floatingPrize = await page.locator('.gods-tumble__award').isVisible()
      await page.screenshot({ path: `${output}/winning-symbols.png` })
    }
    const finalGrid = result.olympusTumble?.steps.at(-1)?.reels ?? result.olympusTumble?.divine?.power?.reels ?? result.reels
    if (!observed.multiplierFlights && result.payout.totalPoints > 0 && result.olympusTumble?.multiplier > 1 && finalGrid.flat().some(symbol => /^X/.test(symbol))) {
      await expect(game).toHaveAttribute('data-phase', 'collect', { timeout: 20000 })
      assert.ok(await page.locator('.olympus-multiplier-collection__flights > span').count() > 0)
      observed.multiplierFlights = true
      await page.locator('.olympus-game__cabinet').screenshot({ path: `${output}/multiplier-collection.png` })
    }
    await page.waitForFunction(() => !document.querySelector('[data-game-busy]'), { timeout: 25000 })
    await expect(page.getByRole('alert')).toHaveCount(0)
    const dialog = page.getByRole('dialog')
    if (await dialog.isVisible()) {
      const numeric = dialog.locator('.olympus-celebration__counter .olympus-count-up > [aria-hidden]')
      const skip = dialog.getByRole('button', { name: 'Skip count-up', exact: true })
      if (!observed.winCountUp && result.payout.totalPoints >= result.wagerPoints * 8 && await skip.isVisible()) {
        const target = await dialog.locator('.olympus-count-up').getAttribute('aria-label')
        const first = await numeric.innerText()
        await page.waitForTimeout(250)
        const later = await numeric.innerText()
        assert.notEqual(first, later)
        assert.notEqual(first, target)
        observed.winCountUp = true
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
        const card = await dialog.locator('.olympus-celebration__content').boundingBox()
        assert.ok(card && card.x >= 0 && card.x + card.width <= page.viewportSize().width + 1, 'The animated win card must stay inside the viewport.')
        await page.screenshot({ path: `${output}/big-win-counting.png` })
        const alreadySettled = await wallet()
        await skip.click()
        assert.equal(await numeric.innerText(), target)
        observed.skipExact = true
        await page.screenshot({ path: `${output}/big-win-final.png` })
        await dialog.getByRole('button', { name: 'Continue', exact: true }).click()
        assert.equal((await wallet()).settlements.length, alreadySettled.settlements.length)
      } else {
        if (await skip.isVisible()) await skip.click({ timeout: 1500 }).catch(async error => { if (await skip.isVisible()) throw error })
        if (await dialog.isVisible()) await dialog.getByRole('button', { name: 'Continue', exact: true }).click()
      }
    }
    if (rounds % 10 === 0) console.log(JSON.stringify({ completedRounds: rounds + 1, observed }))
  }
  assert.ok(Object.values(observed).every(Boolean), `Not all effects were naturally observed: ${JSON.stringify(observed)}`)
  const after = await wallet()
  const settled = after.settlements.slice(before.settlements.length)
  assert.equal(settled.length, rounds)
  assert.equal(after.balanceCents, before.balanceCents + settled.reduce((sum, entry) => sum - entry.request.wagerCents + entry.request.payoutCents, 0))
  assert.deepEqual(errors, [])
  const report = { productionEngine: true, testFundsOnly: true, forcedOutcomes: false, mobile, settledRounds: rounds, observed, browserErrors: errors }
  writeFileSync(`${output}/verification.json`, JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify(report))
} finally { await browser.close() }
