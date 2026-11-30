import type { Position, PresentationEvent, SymbolId, WinningWay } from './contracts.js'

export type WinTier = 'big' | 'mega' | 'epic' | 'max'
export type WayLabel = { amountCents: number; positions: Position[]; ways?: number; symbol?: SymbolId; atMs: number; color: string }
export type CabinetWinPlan = {
  amountCents: number
  waysMs: number
  wayGroups: WayLabel[]
  banner: null | { tier: WinTier; title: string; atMs: number; countUpMs: number; holdMs: number; fadeMs: number; manual: boolean; tiers: { tier: WinTier; atMs: number }[] }
}
export type WinContext = { wagerCents?: number; winningWays?: readonly WinningWay[]; maxPending?: boolean }
export const WAY_LABEL_MS = 1_120
export const TOTAL_WIN_TIMING = Object.freeze({ leadMs: 350, countMs: 1_900, fadeMs: 400 })
const TIERS: readonly WinTier[] = ['big', 'mega', 'epic', 'max']
export const winTierTitle = (tier: WinTier) => `${tier.toUpperCase()} WIN`
const tierFor = (amount: number, wager: number): WinTier | null => amount >= wager * 15_000 ? 'max' : amount >= wager * 100 ? 'epic' : amount >= wager * 50 ? 'mega' : amount >= wager * 15 ? 'big' : null
const colorFor = (amount: number, wager: number) => amount < wager ? '#90f49e' : amount < wager * 5 ? '#89d9ff' : amount < wager * 25 ? '#e3a2ff' : amount < wager * 100 ? '#ff8c80' : '#ffdb72'

/** Presentation reads credited cents; it never evaluates ways, rates or an award. */
export function buildCabinetWinPlan(event: PresentationEvent, context: WinContext = {}): CabinetWinPlan | undefined {
  const amountCents = event.amountCents ?? 0
  if (!amountCents || !['win-evaluated', 'max-win'].includes(event.type)) return undefined
  const wager = context.wagerCents && context.wagerCents > 0 ? context.wagerCents : undefined
  const source = event.type === 'win-evaluated' ? context.winningWays?.filter(way => way.amountCents > 0) ?? [] : []
  const interval = source.length > 3 ? 100 : 200
  let remaining = amountCents
  const wayGroups: WayLabel[] = []
  for (const way of source) {
    const shown = Math.min(remaining, way.amountCents)
    if (!shown) break
    wayGroups.push({ amountCents: shown, positions: way.positions, ways: way.ways, symbol: way.symbol, atMs: wayGroups.length * interval, color: colorFor(shown, wager ?? amountCents) })
    remaining -= shown
  }
  // Older replies may have no itemized ways. Show the authoritative amount without inventing a way count.
  if (event.type === 'win-evaluated' && !wayGroups.length)
    wayGroups.push({ amountCents, positions: event.positions, atMs: 0, color: colorFor(amountCents, wager ?? amountCents) })
  const waysMs = wayGroups.length ? wayGroups.at(-1)!.atMs + WAY_LABEL_MS : 0
  const tier = event.type === 'max-win' ? 'max' : context.maxPending || !wager ? null : tierFor(amountCents, wager)
  let banner: CabinetWinPlan['banner'] = null
  if (tier) {
    const countUpMs = tier === 'big' ? 5_000 : tier === 'mega' ? 7_500 : 10_000
    const tiers = TIERS.slice(0, TIERS.indexOf(tier) + 1).map((step, index, all) => ({ tier: step, atMs: waysMs + index * countUpMs / all.length }))
    banner = { tier, title: winTierTitle(tier), atMs: waysMs, countUpMs, holdMs: 1_400, fadeMs: 950, manual: tier === 'epic' || tier === 'max', tiers }
  }
  return { amountCents, waysMs, wayGroups, banner }
}

export function sampleWinCounter(plan: CabinetWinPlan, elapsedMs: number, skipped = false) {
  const banner = plan.banner
  if (!banner) return { amountCents: plan.amountCents, complete: true, tier: null }
  const countElapsed = Math.max(0, elapsedMs - banner.atMs)
  const complete = skipped || countElapsed >= banner.countUpMs
  const amountCents = complete ? plan.amountCents : Math.floor(plan.amountCents * Math.min(1, countElapsed / banner.countUpMs))
  const tier = complete ? banner.tier : [...banner.tiers].reverse().find(step => elapsedMs >= step.atMs)?.tier ?? banner.tiers[0].tier
  return { amountCents, complete, tier }
}

export function winPresentationDuration(plan?: CabinetWinPlan) {
  if (!plan) return 0
  return plan.banner ? plan.banner.atMs + plan.banner.countUpMs + plan.banner.holdMs + plan.banner.fadeMs : plan.waysMs
}

export function sampleTotalWinCounter(amountCents: number, elapsedMs: number, skipped = false) {
  const progress = Math.max(0, Math.min(1, (elapsedMs - TOTAL_WIN_TIMING.leadMs) / TOTAL_WIN_TIMING.countMs))
  return { amountCents: skipped || progress === 1 ? amountCents : Math.floor(amountCents * (1 - (1 - progress) ** 3)), complete: skipped || progress === 1 }
}
