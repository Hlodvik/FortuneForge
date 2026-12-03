export const CELL_WIDTH = 272;
export const CELL_HEIGHT = 334;

export function projection(width, height) {
  const portrait = width < height;
  const aspect = width / height;
  const zoom = portrait ? .94 - .44 * Math.max(0, Math.min(1, (aspect - .5) / .5)) : .55;
  const fit = Math.min(width / 1334, height / 750);
  return { portrait, zoom, fit, scale: fit * zoom, depthScale: z => 1800 / (1800 - z) };
}

export function spinProfile({ quick = false, freeSpin = false } = {}) {
  return {
    minimum: quick ? 600 : freeSpin ? 3150 : 2000,
    speed: freeSpin ? 20 : 16,
    init: quick || freeSpin ? 100 : 200,
    upward: quick || freeSpin ? .5 : .3,
    start: quick ? (freeSpin ? [0, 1, 2, 3, 4] : [0, 0, 0, 0, 0])
      : freeSpin ? [0, 2, 4, 6, 8] : [0, 1, 2, 3, 4],
    stops: quick ? [0, 1, 2, 3, 4] : [0, 4, 8, 12, 16],
    amplitude: quick && freeSpin ? .5 : freeSpin ? .2 : .05,
    damping: quick ? .5 : freeSpin ? .2 : .3,
  };
}

// Travel is display-only. This function never receives or selects a paid outcome.
export function rollingDistance(elapsedMs, profile, column) {
  const t = Math.max(0, elapsedMs - profile.start[column] * 1000 / profile.speed) / 1000;
  if (t === 0) return 0;
  const init = profile.init / 1000;
  if (t < init) {
    const phase = t / init;
    return -(t * phase * (profile.speed * (1 - phase) + profile.upward * (phase - 2))
      + profile.upward * t) * CELL_HEIGHT;
  }
  return (t - init) * profile.speed * CELL_HEIGHT;
}

export function landingBounce(seconds, profile) {
  const rate = profile.speed / profile.amplitude / Math.sqrt(1 - profile.damping ** 2);
  return profile.amplitude * Math.exp(-rate * profile.damping * seconds)
    * Math.sin(Math.sqrt(1 - profile.damping ** 2) * rate * seconds) * CELL_HEIGHT;
}

export function bounceDuration(profile) {
  return 1000 * (Math.log(profile.amplitude) + Math.log(CELL_HEIGHT))
    / profile.damping / (profile.speed / profile.amplitude / Math.sqrt(1 - profile.damping ** 2));
}

export function positionOf(column, row) {
  return { x: (column - 2) * CELL_WIDTH, y: (row - 1) * CELL_HEIGHT };
}

export const easeOut = t => 1 - (1 - t) ** 3;
