import { isPreparedSlotSpin, type PreparedSlotSpin } from '@fortuneforge/slot-client-core/preparedSpin'
import { OCEAN_ODYSSEY_SLOT_GAME } from './catalog.js'

export const gameId = OCEAN_ODYSSEY_SLOT_GAME.experience.serverGameId
export const version = 'prismfall-v4'
const v3 = 'prismfall-v3'
const priorVersions = ['prismfall-v1', 'prismfall-v2', v3]
export const symbolNames = {
  violet: 'Amethyst', blue: 'Sapphire', green: 'Emerald', gold: 'Citrine', orange: 'Gas giant',
  crown: 'Sun', supernova: 'Supernova', seven: 'Red seven', wild: 'Star wild',
}
export type Gem = keyof typeof symbolNames
type PayingGem = Exclude<Gem, 'wild'>
type BaseRules = {
  symbols: Gem[]; wild: 'wild'; lines: number[][]
  rtp: number; hitRate: number; maximumWin: number
  minimumWagerPoints: number; maximumWagerPoints: number; wagerIncrementPoints: number; pointValueInCents: number
}
export type CurrentRules = BaseRules & {
  lineMatchCounts: (3 | 5)[]; lineMultipliersTenths: number[]; symbolPercents: Record<string, number>
}
type HistoricalRules = BaseRules & {
  lineMatchCounts?: undefined; lineMultipliersTenths?: undefined; symbolPercents?: undefined
  pays: Record<string, number[]>
}
export type Rules = CurrentRules | HistoricalRules
export type Operation = PreparedSlotSpin & { engineVersion?: string | null }
export type State = {
  pendingOperation?: Operation | null; slotsCreditsBalance: number
  rules: CurrentRules; v3Rules: CurrentRules; legacyRules: HistoricalRules
  freeSpinsRemaining: number; freeSpinWagerPoints?: number | null
}
export type Win = {
  line: number; direction: 'left' | 'right'; symbol: PayingGem; count: number; awardPoints: number
}
export type Step = { grid: Gem[][]; held: number[]; expanded: number[]; wins: Win[]; awardPoints: number }
export type Result = {
  spinId: string; slotsCreditsBalance: number; pointValueInCents: number
  wagerPoints: number; steps: Step[]; awardPoints: number
}

function requireValid(condition: unknown): asserts condition {
  if (!condition) throw new Error('The game reply could not be verified. Reconnect to check the round.')
}
const integer = (x: unknown, min = 0): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= min
const balance = (x: unknown) => typeof x === 'number' && Number.isFinite(x) && x >= 0
const sharedSymbols = (Object.keys(symbolNames) as Gem[]).filter(id => id !== 'supernova' && id !== 'seven')
const versionSymbol = (engineVersion?: string) => engineVersion === version ? 'supernova' : 'seven'
export function isOperation(value: unknown): value is Operation {
  if (!isPreparedSlotSpin(value)) return false
  const saved = (value as Operation).engineVersion
  return saved == null || saved === version || priorVersions.includes(saved)
}

export function activeRules(state: State, operation = state.pendingOperation): Rules {
  if (!operation) return state.freeSpinsRemaining > 0 ? state.legacyRules : state.rules
  if (operation.engineVersion === v3) return state.v3Rules
  return operation.engineVersion === version ? state.rules : state.legacyRules
}

function checkRules(r: Rules, lineCount: number, matchThreeCount = 0, engineVersion?: string) {
  requireValid(r?.wild === 'wild' && Array.isArray(r.symbols) && r.symbols.length === sharedSymbols.length + 1 &&
    r.symbols.includes(versionSymbol(engineVersion)) && sharedSymbols.every(id => r.symbols.includes(id)) &&
    Array.isArray(r.lines) && r.lines.length === lineCount && r.lines.every(line =>
      Array.isArray(line) && line.length === 5 && line.every(row => integer(row) && row < 3)) &&
    integer(r.minimumWagerPoints, 1) && integer(r.maximumWagerPoints, r.minimumWagerPoints) &&
    integer(r.wagerIncrementPoints, 1) && integer(r.pointValueInCents, 1) && integer(r.maximumWin, 1) &&
    [r.rtp, r.hitRate].every(rate => Number.isFinite(rate) && rate > 0 && rate <= 1))
  const paying = r.symbols.filter(id => id !== r.wild)
  if (matchThreeCount) {
    const percents = r.symbolPercents
    requireValid(percents && Object.keys(percents).length === paying.length &&
      paying.every((id, i) => integer(percents[id], 1) && (i === 0 || percents[id] > percents[paying[i - 1]])) &&
      Array.isArray(r.lineMatchCounts) && r.lineMatchCounts.length === r.lines.length &&
      r.lineMatchCounts.every((n, i) => n === (i < matchThreeCount ? 3 : 5)) &&
      Array.isArray(r.lineMultipliersTenths) && r.lineMultipliersTenths.length === r.lines.length &&
      r.lineMultipliersTenths.every((n, i, values) => integer(n, 1) && (!i || n > values[i - 1])))
    // Every permitted stake must yield whole points, including the half-multiplier line.
    for (const id of paying) {
      for (const multiplier of r.lineMultipliersTenths) {
        const rate = percents[id] * multiplier
        requireValid(Number.isSafeInteger(r.maximumWagerPoints * rate) &&
          r.minimumWagerPoints * rate % 1000 === 0 && r.wagerIncrementPoints * rate % 1000 === 0)
      }
    }
  } else {
    requireValid(!r.symbolPercents && r.pays && Object.keys(r.pays).length === paying.length &&
      paying.every(id => Array.isArray(r.pays[id]) && r.pays[id].length === 3 && r.pays[id].every(n => integer(n, 1))))
  }
}

export function readState(value: unknown): State {
  const state = value as State & { engineVersion: string }
  requireValid(state?.engineVersion === version && balance(state.slotsCreditsBalance) &&
    (state.pendingOperation == null || isOperation(state.pendingOperation)) && integer(state.freeSpinsRemaining) &&
    (state.freeSpinWagerPoints == null || integer(state.freeSpinWagerPoints, 1)))
  const perGroup = 7
  checkRules(state.rules, 2 * perGroup, perGroup, version)
  const { lines, lineMultipliersTenths, symbolPercents } = state.rules
  requireValid(new Set(lines.map(path => path.join(','))).size === lines.length &&
    lineMultipliersTenths[0] === 5 && lineMultipliersTenths[perGroup] === 50 &&
    symbolPercents.supernova === 100 && Object.values(symbolPercents).every(percent => percent <= 100))
  checkRules(state.v3Rules, 7, 4, v3)
  checkRules(state.legacyRules, 10)
  return state
}

export function matchesWager(r: Rules, points: number) {
  return integer(points, r.minimumWagerPoints) && points <= r.maximumWagerPoints &&
    (points - r.minimumWagerPoints) % r.wagerIncrementPoints === 0
}

export function lineLabel(rules: Rules, index: number) {
  return rules.lineMultipliersTenths ? rules.lineMultipliersTenths[index] / 10 + '×' : 'Line ' + (index + 1)
}

export function lineGroups(rules: Rules) {
  const groups = new Map<number, number[]>()
  rules.lines.forEach((_, i) => {
    const count = rules.lineMatchCounts?.[i] ?? 0
    if (!groups.has(count)) groups.set(count, [])
    groups.get(count)!.push(i)
  })
  return [...groups]
}

function checkStep(step: Step, held: number[], last: boolean, rules: Rules, wager: number) {
  requireValid(Array.isArray(step?.held) && step.held.length === held.length && step.held.every((n, i) => n === held[i]) &&
    Array.isArray(step.expanded) && step.expanded.length === (last ? 0 : 1) &&
    step.expanded.every(column => [1, 2, 3].includes(column) && !held.includes(column)) &&
    Array.isArray(step.grid) && step.grid.length === 5 && step.grid.every((column, i) =>
      Array.isArray(column) && column.length === 3 && column.every(id => rules.symbols.includes(id)) &&
      column.filter(id => id === rules.wild).length === (held.includes(i) ? 3 : step.expanded.includes(i) ? 1 : 0)))
  const paid = new Set<number>()
  requireValid(integer(step.awardPoints) && Array.isArray(step.wins) && step.wins.length <= rules.lines.length)
  let sum = 0
  for (const win of step.wins) {
    requireValid(integer(win?.line) && win.line < rules.lines.length && !paid.has(win.line) &&
      (win.direction === 'left' || win.direction === 'right') && rules.symbols.includes(win.symbol) && (win.symbol as Gem) !== rules.wild &&
      integer(win.count, rules.lineMatchCounts?.[win.line] ?? 3) && win.count <= 5 && integer(win.awardPoints, 1))
    const thousandths = rules.symbolPercents
      ? rules.symbolPercents[win.symbol] * rules.lineMultipliersTenths[win.line]
      : rules.pays[win.symbol][win.count - 3] * 100
    requireValid(win.awardPoints * 1000 === thousandths * wager)
    const path = rules.lines[win.line]
    for (let i = 0; i < win.count; i++) {
      const reel = win.direction === 'left' ? i : 4 - i
      requireValid(step.expanded.includes(reel) || held.includes(reel) || step.grid[reel][path[reel]] === win.symbol)
    }
    sum += win.awardPoints
    paid.add(win.line)
  }
  requireValid(sum === step.awardPoints)
}

export function readResult(value: unknown, operation: Operation, rules: Rules): Result {
  const spin = value as Result & {
    gameId: string; engineVersion?: string; chargedWagerCents: number; isFreeSpin: boolean
    payout?: { totalPoints: number }; reels?: unknown[][]
  }
  requireValid(spin?.gameId === gameId && typeof spin.spinId === 'string' && spin.spinId.length > 0 &&
    spin.wagerPoints === operation.wagerPoints && balance(spin.slotsCreditsBalance) && integer(spin.pointValueInCents, 1))
  if (!operation.engineVersion) {
    requireValid(!spin.engineVersion && spin.isFreeSpin === operation.useFreeSpin && integer(spin.payout?.totalPoints) &&
      Array.isArray(spin.reels) && spin.reels.length > 0 && spin.reels.every(Array.isArray))
    return { ...spin, steps: [], awardPoints: spin.payout.totalPoints }
  }
  requireValid(spin.engineVersion === operation.engineVersion && rules.symbols.includes(versionSymbol(operation.engineVersion)) &&
    spin.pointValueInCents === rules.pointValueInCents &&
    spin.chargedWagerCents === spin.wagerPoints * rules.pointValueInCents &&
    matchesWager(rules, spin.wagerPoints) && integer(spin.awardPoints) &&
    spin.awardPoints <= rules.maximumWin * spin.wagerPoints &&
    Array.isArray(spin.steps) && spin.steps.length > 0 && spin.steps.length <= 4)
  let awarded = 0
  const held: number[] = []
  for (const [i, step] of spin.steps.entries()) {
    checkStep(step, held, i === spin.steps.length - 1, rules, spin.wagerPoints)
    held.push(...step.expanded)
    held.sort()
    awarded += step.awardPoints
  }
  requireValid(spin.awardPoints === awarded)
  return spin
}
