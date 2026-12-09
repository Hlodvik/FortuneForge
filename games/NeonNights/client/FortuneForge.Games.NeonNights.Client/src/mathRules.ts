import legacy from './assets/rules/payout-schedule-v20.json' with { type: 'json' }
import previous from './assets/rules/payout-schedule-v21.json' with { type: 'json' }
import current from './assets/rules/payout-schedule-v22.json' with { type: 'json' }

export const neonLegacyMathVersion = 'neon-arcade-special-plays-v20'
export const neonPreviousMathVersion = 'neon-arcade-special-plays-v21'
export const neonCurrentMathVersion = 'neon-arcade-special-plays-v22'
export type NeonMathVersion = typeof neonLegacyMathVersion | typeof neonPreviousMathVersion | typeof neonCurrentMathVersion

export function isNeonMathVersion(value: unknown): value is NeonMathVersion {
  return value === neonLegacyMathVersion || value === neonPreviousMathVersion || value === neonCurrentMathVersion
}

export function getNeonMathRules(version?: NeonMathVersion | null) {
  if (version === neonCurrentMathVersion) return current
  const schedule = version === neonPreviousMathVersion ? previous : legacy
  return { ...schedule, sevenPatternMultiplier: 12, jackpot: null, returnQuantum: null }
}

export const neonJackpot = current.jackpot
export const neonJackpotLabel = `FULL-BOARD 777 JACKPOT · ${new Intl.NumberFormat('en-US').format(neonJackpot.multiplier)}×`
