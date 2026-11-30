import type { ReactNode } from 'react'

export const GAME_ID = 'cipher-protocol-v1' as const
export const GAME_TITLE = 'Nightwire' as const
export const SYMBOLS = ['TEN', 'J', 'Q', 'K', 'A', 'CASH', 'RADIO', 'GRENADE', 'CHARGE', 'DEVICE', 'WILD', 'SCATTER', 'INTEL', 'CHIP'] as const
export const GADGETS = ['EMP', 'DRONE', 'HACKER', 'LASER', 'DECOY'] as const
export const EVENT_TYPES = ['reels-settled', 'chip-upgraded', 'gadget-revealed', 'intel-collected', 'specials-collected', 'symbols-dropped', 'gadget-activated', 'gadget-hidden', 'symbols-removed', 'wilds-added', 'ways-expanded', 'wilds-copied', 'win-evaluated', 'bonus-started', 'bonus-retriggered', 'bonus-ended', 'max-win'] as const
export type SymbolId = typeof SYMBOLS[number]
export type GadgetKind = typeof GADGETS[number]
export type EventType = typeof EVENT_TYPES[number]
export type Board = SymbolId[][]
export type Position = { reel: number; row: number }
export type Gadget = { kind: GadgetKind | null; charge: number; elite: boolean }
export type Bonus = { remainingSpins: number; totalAwardedSpins: number; wagerCents: number; totalWinCents: number; gadgets: Gadget[]; bannedSymbols: SymbolId[] }
export type GameState = { version: number; mathModelId: string; bonus: Bonus | null }
export type IntelStack = Position & { amount: number }
export type SymbolDrop = { reel: number; fromRow: number; toRow: number; symbol: SymbolId }
export type CopyEdge = { from: Position; to: Position }
export type PresentationEvent = {
  sequence: number; type: EventType; beforeBoard: Board; afterBoard: Board; positions: Position[]; reelMultipliers: number[]
  intelStacks: IntelStack[]; drops: SymbolDrop[]; refillPositions: Position[]
  copyEdges?: CopyEdge[]
  reel?: number | null; gadget?: GadgetKind | null; charge?: number | null; elite?: boolean | null
  amountCents?: number | null; remainingSpins?: number | null; awardedSpins?: number | null; message?: string | null
}
export type WinningWay = { symbol: SymbolId; reels: number; ways: number; rate: number; amountCents: number; positions: Position[] }
export type Outcome = {
  spinId: string; gameId: typeof GAME_ID; mathModelId: string; wagerCents: number; isBonusSpin: boolean; board: Board
  reelMultipliers: number[]; winCents: number; winningWays: WinningWay[]; events: PresentationEvent[]; state: GameState
  beforeGadgets?: Gadget[]
  receipt: { mathModelId: string; priorStateVersion: number; draws: { maximumExclusive: number; value: number }[] }
}
export type Operation = { operationId: string; wagerCents: number }
export type GameRules = { paytable: { symbol: SymbolId; three: number; four: number; five: number }[]; maxWinMultiplier: number; bonusStartSpins: number[]; maxBonusSpins: number; chargeSteps: number }
export type StateReply = {
  gameId: typeof GAME_ID; mathModelId: string; enabled: boolean; allowedWagersCents: number[]; selectedWagerCents: number
  balanceCents: number; state: GameState; pendingOperation: (Operation & { status: string }) | null; rules: GameRules
}
export type SpinReply = { operationId: string; gameId: typeof GAME_ID; mathModelId: string; balanceCents: number; outcome: Outcome; state: GameState }
export type AuthenticatedFetch = (path: string, init?: RequestInit) => Promise<Response>
export type CipherProtocolProps = {
  account?: { userId: string; balances?: { slotsCredits: number } }
  authenticatedFetch?: AuthenticatedFetch; demoMode?: boolean; paymentAlerts?: ReactNode
  renderShell?: (props: { balance: number; onNavigate: () => void; children: ReactNode }) => ReactNode
  onSpinStateChange?: (busy: boolean) => void
}

const record = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const integer = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
const positive = (v: unknown): v is number => integer(v) && v > 0
const rate = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0
const symbol = (v: unknown): v is SymbolId => typeof v === 'string' && (SYMBOLS as readonly string[]).includes(v)
const gadget = (v: unknown): v is GadgetKind => typeof v === 'string' && (GADGETS as readonly string[]).includes(v)
const nullable = <T>(v: unknown, check: (v: unknown) => v is T): v is T | null | undefined => v == null || check(v)
export const isPosition = (v: unknown): v is Position => record(v) && integer(v.reel) && v.reel < 5 && integer(v.row) && v.row < 4
export const isBoard = (v: unknown): v is Board => Array.isArray(v) && v.length === 5 && v.every(r => Array.isArray(r) && r.length === 4 && r.every(symbol))
const multipliers = (v: unknown): v is number[] => Array.isArray(v) && v.length === 5 && v.every(n => positive(n) && n <= 3)
const positions = (v: unknown): v is Position[] => Array.isArray(v) && v.length <= 20 && v.every(isPosition) && new Set(v.map(p => `${p.reel}:${p.row}`)).size === v.length
export const isOperation = (v: unknown): v is Operation => record(v) && typeof v.operationId === 'string' && /^[0-9a-fA-F]{32}$/.test(v.operationId) && positive(v.wagerCents)
export function isGameState(v: unknown): v is GameState {
  if (!record(v) || !integer(v.version) || !text(v.mathModelId)) return false
  if (v.bonus === null) return true
  const b = v.bonus
  return record(b) && integer(b.remainingSpins) && positive(b.totalAwardedSpins) && b.totalAwardedSpins <= 30 && b.remainingSpins <= b.totalAwardedSpins &&
    positive(b.wagerCents) && integer(b.totalWinCents) && Array.isArray(b.gadgets) && b.gadgets.length === 5 &&
    b.gadgets.every(g => record(g) && integer(g.charge) && g.charge <= 3 && (g.kind === null ? g.charge === 0 : gadget(g.kind)) && typeof g.elite === 'boolean') &&
    Array.isArray(b.bannedSymbols) && b.bannedSymbols.every(symbol)
}
export function isPresentationEvent(v: unknown): v is PresentationEvent {
  return record(v) && integer(v.sequence) && (EVENT_TYPES as readonly unknown[]).includes(v.type) && isBoard(v.beforeBoard) && isBoard(v.afterBoard) &&
    positions(v.positions) && multipliers(v.reelMultipliers) && Array.isArray(v.intelStacks) && v.intelStacks.length <= 20 &&
    v.intelStacks.every(s => record(s) && positive(s.amount) && s.amount <= 3 && isPosition(s)) &&
    new Set(v.intelStacks.map(s => `${s.reel}:${s.row}`)).size === v.intelStacks.length &&
    Array.isArray(v.drops) && v.drops.length <= 20 && v.drops.every(d => record(d) && integer(d.reel) && d.reel < 5 && integer(d.fromRow) && d.fromRow < 4 && integer(d.toRow) && d.toRow < 4 && d.toRow >= d.fromRow && symbol(d.symbol)) &&
    positions(v.refillPositions) && (v.copyEdges === undefined || Array.isArray(v.copyEdges) && v.copyEdges.length <= 40 &&
      v.copyEdges.every(edge => record(edge) && isPosition(edge.from) && isPosition(edge.to) && edge.from.row === edge.to.row && Math.abs(edge.from.reel - edge.to.reel) === 1 &&
        (v.beforeBoard as Board)[edge.from.reel][edge.from.row] === 'WILD' && (v.afterBoard as Board)[edge.to.reel][edge.to.row] === 'WILD' &&
        (v.positions as Position[]).some(position => position.reel === (edge.to as Position).reel && position.row === (edge.to as Position).row))) &&
    nullable(v.reel, (n): n is number => integer(n) && n < 5) && nullable(v.gadget, gadget) &&
    nullable(v.charge, (n): n is number => integer(n) && n <= 3) && nullable(v.elite, (b): b is boolean => typeof b === 'boolean') &&
    nullable(v.amountCents, integer) && nullable(v.remainingSpins, (n): n is number => integer(n) && n <= 30) &&
    nullable(v.awardedSpins, (n): n is number => integer(n) && n <= 20 && v.type === 'bonus-retriggered' && n <= (v.positions as Position[]).length) &&
    nullable(v.message, (s): s is string => typeof s === 'string')
}
export function isOutcome(v: unknown): v is Outcome {
  if (!record(v) || !text(v.spinId) || v.gameId !== GAME_ID || !text(v.mathModelId) || !positive(v.wagerCents) || typeof v.isBonusSpin !== 'boolean' ||
    !isBoard(v.board) || !multipliers(v.reelMultipliers) || !integer(v.winCents) || !isGameState(v.state) || v.state.mathModelId !== v.mathModelId ||
    !(v.beforeGadgets === undefined || Array.isArray(v.beforeGadgets) && v.beforeGadgets.length === 5 &&
      v.beforeGadgets.every(g => record(g) && integer(g.charge) && g.charge < 3 && (g.charge === 0 ? g.kind === null : gadget(g.kind)) && typeof g.elite === 'boolean') &&
      (v.isBonusSpin || v.beforeGadgets.every(g => g.kind === null && g.charge === 0 && !g.elite))) ||
    !Array.isArray(v.events) || v.events.length < 2 || v.events.length > 200 || !v.events.every(isPresentationEvent)) return false
  const events = v.events as PresentationEvent[]
  if (events[0].type !== 'reels-settled' || !events.some(e => e.type === 'win-evaluated') ||
    events.some((e, i) => i > 0 && (e.sequence <= events[i - 1].sequence || JSON.stringify(e.beforeBoard) !== JSON.stringify(events[i - 1].afterBoard))) ||
    JSON.stringify(events.at(-1)?.afterBoard) !== JSON.stringify(v.board)) return false
  if (!Array.isArray(v.winningWays) || !v.winningWays.every(w => record(w) && symbol(w.symbol) && integer(w.reels) && w.reels >= 3 && w.reels <= 5 &&
    positive(w.ways) && typeof w.rate === 'number' && Number.isFinite(w.rate) && w.rate >= 0 && integer(w.amountCents) && positions(w.positions))) return false
  const receipt = v.receipt
  return record(receipt) && receipt.mathModelId === v.mathModelId && integer(receipt.priorStateVersion) && Array.isArray(receipt.draws) &&
    receipt.draws.every(d => record(d) && positive(d.maximumExclusive) && integer(d.value) && d.value < d.maximumExclusive)
}
export function parseStateReply(v: unknown): StateReply {
  if (!record(v) || v.gameId !== GAME_ID || !text(v.mathModelId) || typeof v.enabled !== 'boolean' || !integer(v.balanceCents) ||
    !isGameState(v.state) || v.state.mathModelId !== v.mathModelId || !Array.isArray(v.allowedWagersCents) || !v.allowedWagersCents.length ||
    !v.allowedWagersCents.every(positive) || !positive(v.selectedWagerCents) || !v.allowedWagersCents.includes(v.selectedWagerCents) ||
    !(v.pendingOperation === null || isOperation(v.pendingOperation) && text((v.pendingOperation as unknown as Record<string, unknown>).status)) || !record(v.rules) ||
    !Array.isArray(v.rules.paytable) || !v.rules.paytable.length || !v.rules.paytable.every(p => record(p) && symbol(p.symbol) && rate(p.three) && rate(p.four) && rate(p.five)) ||
    !positive(v.rules.maxWinMultiplier) || !positive(v.rules.maxBonusSpins) || !positive(v.rules.chargeSteps) ||
    !Array.isArray(v.rules.bonusStartSpins) || v.rules.bonusStartSpins.length !== 3 || !v.rules.bonusStartSpins.every(positive)) throw new Error(`The ${GAME_TITLE} service returned an invalid session. Reload before playing.`)
  return v as StateReply
}
export function parseSpinReply(v: unknown, expected: Operation): SpinReply {
  if (!record(v) || v.gameId !== GAME_ID || v.operationId !== expected.operationId || !text(v.mathModelId) || !integer(v.balanceCents) ||
    !isGameState(v.state) || !isOutcome(v.outcome) || v.outcome.wagerCents !== expected.wagerCents || v.outcome.mathModelId !== v.mathModelId ||
    JSON.stringify(v.state) !== JSON.stringify(v.outcome.state)) throw new Error('The spin reply could not be verified. Recover this operation before starting another spin.')
  return { ...v, outcome: { ...v.outcome, events: v.outcome.events.map(event => ({ ...event, copyEdges: event.copyEdges ?? [] })) } } as SpinReply
}
