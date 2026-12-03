// Edited: 2026-11-18T19:58:40-06:00 | Computer: Vinnabok
import type { GridPosition, SlotSymbolId } from '@fortuneforge/slot-client-core'
import type { OlympusGod } from './divine'

export const GODS_TUMBLE_COLUMNS = 6
export const GODS_TUMBLE_ROWS = 5
export const GODS_TUMBLE_GAME_ID = 'gods-of-olympus-v1'
export const GODS_TUMBLE_MULTIPLIERS = { X2: 2, X3: 3, X5: 5, X10: 10 } as const
export const GODS_TUMBLE_MULTIPLIER_CAP = 25
const BASE_SYMBOLS: readonly SlotSymbolId[] = ['2', '3', '4', '5', '6', '7', '8', 'A', 'J']
export const GODS_TUMBLE_SYMBOLS: readonly SlotSymbolId[] = [
  ...BASE_SYMBOLS, ...Object.keys(GODS_TUMBLE_MULTIPLIERS), 'FREE', 'ACE',
]

export const GODS_TUMBLE_INITIAL_REELS = Array.from({ length: GODS_TUMBLE_COLUMNS }, (_, reel) =>
  Array.from({ length: GODS_TUMBLE_ROWS }, (_, row) =>
    BASE_SYMBOLS[(reel * GODS_TUMBLE_ROWS + row) % BASE_SYMBOLS.length]),
)

export type GodsTumbleAward = {
  symbol: SlotSymbolId
  amountPoints: number
  positions: GridPosition[]
}

export type GodsTumbleStep = {
  awards: GodsTumbleAward[]
  cleared: GridPosition[]
  reels: SlotSymbolId[][]
  dropRows: number[][]
  amountPoints: number
}

export type GodsTumbleResult = {
  initialReels: SlotSymbolId[][]
  steps: GodsTumbleStep[]
  totalPoints: number
  baseTotalPoints?: number
  multiplier?: number
  divine?: {
    context: { isBonus: boolean; god: OlympusGod | null; multiplierBefore: number; spinsPlayed: number; spinsRemaining: number; previousAwardedPoints: number }
    power: { god: OlympusGod; positions: GridPosition[]; reels: string[][] } | null
    scatters: number; freeSpinsAwarded: number; collectedMultiplier: number; clearGridPoints: number; promisePoints: number
  }
}
