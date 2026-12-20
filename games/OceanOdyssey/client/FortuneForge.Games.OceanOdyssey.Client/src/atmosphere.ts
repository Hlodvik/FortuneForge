// Only the moving cloud layer is rasterized. The underlying artwork and its light stay fixed.
export const cloudSize = 224
const weatherSpeed = .5
const tau = 2 * Math.PI
const wrap = 512
const stormRows = 24
const mask = wrap - 1
const saturate = (x: number) => Math.min(1, Math.max(0, x))

// Periodic in longitude so a cloud can cross the seam without a visible jump.
function cloudTexture() {
  const texture = new Float32Array(wrap * (128 + stormRows))
  for (let row = 0; row < 128; row++) {
    const y = row * .25
    for (let col = 0; col < wrap; col++) {
      const x = col * tau / wrap
      const billow = Math.sin(5 * x + y) + .46 * Math.sin(9 * x - 1.4 * y)
      const v = y + .76 * billow + .28 * Math.sin(19 * x + 2 * y + billow)
      const wisps = Math.sin(22 * x + 3 * v + 1.5 * Math.sin(4 * x - v))
      texture[row * wrap + col] = .49 * Math.sin(7 * x + 1.8 * v + wisps * .4)
        + .31 * Math.sin(13 * x - 2.7 * v + billow) + .22 * wisps + .11 * Math.sin(44 * x + 5 * v)
    }
  }
  // Two sweeping arms carry the painted coral vortex around its center.
  for (let row = 0; row < stormRows; row++) {
    for (let col = 0; col < wrap; col++) {
      const phase = tau * col / wrap
      texture[(128 + row) * wrap + col] = .82 * Math.sin(2 * phase + .355 * row + .32 * Math.sin(3 * phase))
        + .18 * Math.cos(5 * phase + .72 * row)
    }
  }
  return texture
}

export function makeAtmosphere() {
  const texture = cloudTexture()
  const pixels = cloudSize ** 2
  const offset = new Float32Array(pixels)
  const velocity = new Float32Array(pixels)
  const strength = new Float32Array(pixels)
  const row = new Float32Array(pixels)
  const tilt = .103
  const cos = Math.cos(tilt), sin = Math.sin(tilt)
  const radius = cloudSize * .493

  // Intersect each viewing ray with the front hemisphere, then tilt into the planet's equatorial frame.
  for (let i = 0; i < pixels; i++) {
    const dx = (i % cloudSize + .5 - cloudSize / 2) / radius
    const dy = (Math.floor(i / cloudSize) + .5 - cloudSize / 2) / radius
    const x = dx * cos - dy * sin
    const y = dx * sin + dy * cos
    const depth = 1 - x * x - y * y
    if (depth <= 0) continue
    const z = Math.sqrt(depth)
    const longitude = Math.atan2(x, z)
    const latitude = Math.asin(y)
    const light = saturate((z - .22) * 1.65) * saturate(1 - .65 * dx - .22 * dy)
    // Project the painted storm in the tilted frame, in units of the globe's radius.
    const sx = (x - .33) / .401
    const sy = (y - .32) / .196
    const r = Math.hypot(sx, sy)
    if (r < 1) {
      offset[i] = Math.atan2(sy, sx) * wrap / tau
      velocity[i] = .77 * wrap / tau
      row[i] = 128 + (stormRows - 2) * r
      strength[i] = light * 163 * saturate((r - .04) * 5) * saturate((1 - r) * 5)
    } else {
      // Each jet keeps a constant angular velocity. Taper its edges to prevent
      // neighboring latitudes shearing a cloud into thin streaks over long sessions.
      const band = (latitude + .014 * Math.sin(7 * longitude + 15 * latitude)) / .224
      const jet = Math.round(band)
      offset[i] = longitude * wrap / tau
      velocity[i] = (jet % 2 ? -.125 : .18) * (1 - .075 * Math.abs(jet)) * wrap / tau
      row[i] = 63 + 8 * band
      strength[i] = light * 100 * saturate((r - 1) * 5) * saturate((.5 - Math.abs(band - jet)) * 7)
    }
  }

  return (rgba: Uint8ClampedArray, seconds: number) => {
    const time = seconds * weatherSpeed
    for (let i = 0; i < pixels; i++) {
      if (!strength[i]) continue
      const u = offset[i] - time * velocity[i]
      const j = Math.floor(u)
      const y = Math.floor(row[i])
      const left = y * wrap + (j & mask)
      const right = y * wrap + ((j + 1) & mask)
      const a = texture[left] + (texture[left + wrap] - texture[left]) * (row[i] - y)
      const b = texture[right] + (texture[right + wrap] - texture[right]) * (row[i] - y)
      const value = a + (b - a) * (u - j)
      const p = 4 * i
      rgba[p] = value > 0 ? 255 : 192
      rgba[p + 1] = value > 0 ? 237 : 38
      rgba[p + 2] = value > 0 ? 183 : 71
      rgba[p + 3] = strength[i] * Math.abs(value)
    }
  }
}
