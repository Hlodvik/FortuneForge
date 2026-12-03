/** Display timing only; paid round generation and settlement never depend on it. */
export const OLYMPUS_REEL_MOTION = {
  minimumSpinMs: 480,
  loopMs: 320,
  landingMs: 380,
  columnStaggerMs: 55,
  settleMs: 50,
} as const

export const olympusLandingDuration = (columns: number) => OLYMPUS_REEL_MOTION.landingMs
  + Math.max(0, columns - 1) * OLYMPUS_REEL_MOTION.columnStaggerMs + OLYMPUS_REEL_MOTION.settleMs
