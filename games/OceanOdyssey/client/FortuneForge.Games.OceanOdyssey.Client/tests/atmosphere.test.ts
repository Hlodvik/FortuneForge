import { describe, expect, it } from 'vitest'
import { cloudSize, makeAtmosphere } from '../src/atmosphere.js'

describe('Gas giant weather', () => {
  const paint = makeAtmosphere()
  function sample(seconds: number) {
    const rgba = new Uint8ClampedArray(4 * cloudSize ** 2)
    paint(rgba, seconds)
    return rgba
  }

  it('moves the atmosphere while keeping the space outside the planet clear', () => {
    const start = sample(0)
    const next = sample(.5)
    let moving = 0
    let stray = 0
    for (let i = 0; i < cloudSize ** 2; i++) {
      const alpha = 4 * i + 3
      const x = (i % cloudSize + .5) / cloudSize - .5
      const y = (Math.floor(i / cloudSize) + .5) / cloudSize - .5
      if (x * x + y * y >= .25) stray += start[alpha] + next[alpha]
      if (Math.abs(start[alpha] - next[alpha]) > 8) moving++
    }
    expect(stray).toBe(0)
    expect(moving).toBeGreaterThan(cloudSize ** 2 / 4)
  })

  it('keeps the cloud bands coherent after an hour of drift', () => {
    const variation = (frame: Uint8ClampedArray) => {
      let total = 0
      // Signed cloud opacity measures light and dark wisps on a common scale.
      const intensity = (p: number) => frame[p + 3] * (frame[p] === 255 ? 1 : -1)
      for (let p = cloudSize * 4; p < frame.length; p += 4)
        total += Math.abs(intensity(p) - intensity(p - cloudSize * 4))
      return total
    }
    const ratio = variation(sample(3600)) / variation(sample(0))
    expect(ratio).toBeGreaterThan(.75)
    expect(ratio).toBeLessThan(1.25)
  })
})
