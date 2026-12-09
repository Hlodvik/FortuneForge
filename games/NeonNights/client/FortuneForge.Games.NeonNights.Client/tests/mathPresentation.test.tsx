import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { isNeonSpinResult, isNeonState } from '../src/api'
import { NeonHelp } from '../src/components/NeonHelp'
import { NeonDiscoHelp } from '../src/components/NeonDiscoHelp'
import { getNeonSymbols } from '../src/manifest'
import { getNeonMathRules, neonCurrentMathVersion, neonJackpot, neonLegacyMathVersion, neonPreviousMathVersion } from '../src/mathRules'
import { emptyNeonState } from '../src/roundState'
import { NEON_CAR_SYMBOL_SET_ID, NEON_GAME_ID } from '../src/types'

function jackpotResult(car: boolean) {
  const rows = car ? 7 : 4
  const amount = 300 * neonJackpot.multiplier
  const positions = Array.from({ length: 5 }, (_, reel) => Array.from({ length: rows }, (_, row) => ({ reel, row }))).flat()
  return { ...emptyNeonState, mathVersion: neonCurrentMathVersion, nextMathVersion: neonCurrentMathVersion,
    spinId: 'full-board-jackpot', gameId: NEON_GAME_ID,
    symbolSetId: car ? NEON_CAR_SYMBOL_SET_ID : 'neon-arcade-symbols-v3',
    wagerPoints: 300, pointValueInCents: 1, slotsCreditsBalance: amount / 100,
    reels: Array.from({ length: 5 }, () => Array.from({ length: rows }, () => 'BANANA')),
    isFreeSpin: car, freeSpinsAwarded: 0, bananaBonusPoints: amount,
    neonArcade: { featureGamesEnabled: true, bonusSymbolCount: 0, activators: [] },
    payout: { totalPoints: amount, paylines: [{ paylineId: neonJackpot.awardId, amountPoints: amount,
      matches: [{ amountPoints: amount, multiplier: neonJackpot.multiplier,
        match: { symbolId: 'BANANA', matchLength: positions.length, positions, wildPositions: [] } }] }] } }
}

it.each([false, true])('accepts the settled full-board jackpot with exactly one award, Car=%s', car => {
  expect(isNeonSpinResult(jackpotResult(car))).toBe(true)
})

it.each(['duplicate cell', 'wrong symbol', 'wrong amount', 'extra pattern', 'old math', 'wrong multiplier', 'missing award', 'wrong mode'] as const)(
  'rejects malformed full-board jackpot evidence: %s', corruption => {
    const result = jackpotResult(false)
    const award = result.payout.paylines[0].matches[0]
    if (corruption === 'duplicate cell') award.match.positions[1] = award.match.positions[0]
    if (corruption === 'wrong symbol') result.reels[0][0] = '2'
    if (corruption === 'wrong amount') result.payout.totalPoints--
    if (corruption === 'extra pattern') result.payout.paylines.push(structuredClone(result.payout.paylines[0]))
    if (corruption === 'old math') Object.assign(result, { mathVersion: neonLegacyMathVersion })
    if (corruption === 'wrong multiplier') award.multiplier--
    if (corruption === 'missing award') result.payout.paylines = []
    if (corruption === 'wrong mode') result.isFreeSpin = true
    expect(isNeonSpinResult(result)).toBe(false)
  })

it('keeps the guide prices and jackpot help tied to the displayed math version', () => {
  expect(getNeonSymbols().guidePayoutScale).toBe(.929)
  expect(getNeonSymbols(neonLegacyMathVersion, true).guidePayoutScale).toBe(.7)
  expect(getNeonSymbols(neonPreviousMathVersion).guidePayoutScale).toBe(.76)
  expect(getNeonSymbols(neonPreviousMathVersion, true).guidePayoutScale).toBe(.7)
  const rules = getNeonMathRules(neonCurrentMathVersion)
  expect(getNeonSymbols(neonCurrentMathVersion).guidePayoutScale).toBe(rules.base)
  expect(getNeonSymbols(neonCurrentMathVersion, true).guidePayoutScale).toBe(rules.car)
  const current = renderToStaticMarkup(<NeonHelp mathVersion={neonCurrentMathVersion} />)
  expect(current).toContain('Full-board jackpot')
  expect(current).toContain(`${rules.sevenPatternMultiplier}×`)
  expect(current).toContain('all 35 Car Play positions')
  expect(current).toContain(`nearest ${rules.returnQuantum}×`)
  const legacy = renderToStaticMarkup(<NeonHelp mathVersion={neonLegacyMathVersion} />)
  expect(legacy).toContain('12×')
  expect(legacy).not.toContain('Full-board jackpot')
  expect(legacy).not.toContain('Award rounding')
  expect(renderToStaticMarkup(<NeonDiscoHelp wager={3} mathVersion={neonCurrentMathVersion} />)).toContain(`nearest ${rules.returnQuantum}×`)
  expect(renderToStaticMarkup(<NeonDiscoHelp wager={3} mathVersion={neonLegacyMathVersion} />)).not.toContain('rounded')
})

it('accepts omitted legacy math versions and rejects unsupported explicit versions', () => {
  expect(isNeonState(emptyNeonState)).toBe(true)
  expect(isNeonState({ ...emptyNeonState, mathVersion: neonCurrentMathVersion })).toBe(true)
  expect(isNeonState({ ...emptyNeonState, mathVersion: 'unrecognized-math' })).toBe(false)
  expect(isNeonSpinResult({ ...jackpotResult(false), nextMathVersion: 'unrecognized-math' })).toBe(false)
})
