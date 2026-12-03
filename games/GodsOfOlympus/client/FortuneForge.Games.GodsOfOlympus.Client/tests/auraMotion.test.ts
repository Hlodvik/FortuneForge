import { expect, it } from 'vitest'
import { OLYMPUS_AURA, sampleOlympusAura } from '../src/olympusAuraMotion'

it('uses the captured entry flash and alternating blue/pink mesh breathing instead of rotating rays', () => {
  const blue = OLYMPUS_AURA.layers.find(layer => layer.name === 'blue_glow')!
  const pink = OLYMPUS_AURA.layers.find(layer => layer.name === 'pink_glow')!
  expect(OLYMPUS_AURA.layers).toHaveLength(8)
  expect(sampleOlympusAura(blue, 0).opacity).toBe(0)
  expect(sampleOlympusAura(blue, .2333).opacity).toBe(1)
  expect(sampleOlympusAura(blue, 0).width).toBeCloseTo(679.6919, 3)
  const resting = OLYMPUS_AURA.enterSeconds
  expect(sampleOlympusAura(blue, resting).width).toBeCloseTo(1777, 3)
  expect(sampleOlympusAura(blue, resting + .6667).width).toBeCloseTo(2029.56652, 3)
  expect(sampleOlympusAura(pink, resting).width).toBeGreaterThan(sampleOlympusAura(pink, resting + .6667).width)
  expect(sampleOlympusAura(blue, resting + OLYMPUS_AURA.loopSeconds).width).toBeCloseTo(1777, 3)
})
