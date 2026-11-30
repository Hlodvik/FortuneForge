export const RADIO_WIN_THRESHOLDS = Object.freeze({ excellent: 5, secured: 25, success: 100 })
export const RADIO_REACTION_MS = 1_600
export type RadioWinTier = keyof typeof RADIO_WIN_THRESHOLDS
export type RadioWinReaction = { spinId: string; tier: RadioWinTier; text: string; durationMs: number }
export const RADIO_LINES: Readonly<Record<RadioWinTier, string>> = Object.freeze({
  excellent: 'Excellent', secured: 'Package secured', success: 'Mission success',
})

/** Display-only selection from an authoritative settled result, highest tier only. */
export function selectRadioWinReaction(spinId: string, winCents: number, wagerCents: number,
  thresholds: Readonly<Record<RadioWinTier, number>> = RADIO_WIN_THRESHOLDS): RadioWinReaction | null {
  if (!spinId || !Number.isSafeInteger(winCents) || winCents <= 0 || !Number.isSafeInteger(wagerCents) || wagerCents <= 0) return null
  const tier = (['success', 'secured', 'excellent'] as const).find(candidate => winCents / wagerCents >= thresholds[candidate])
  return tier ? { spinId, tier, text: RADIO_LINES[tier], durationMs: RADIO_REACTION_MS } : null
}
