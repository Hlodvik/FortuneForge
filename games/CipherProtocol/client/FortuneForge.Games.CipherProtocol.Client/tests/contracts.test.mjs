import test from 'node:test'
import assert from 'node:assert/strict'
import { GAME_ID, isGameState, isOutcome, isPresentationEvent, parseSpinReply, parseStateReply } from '../dist/types/contracts.js'
import { createCipherApi } from '../dist/types/api.js'

const board = () => Array.from({ length: 5 }, () => ['TEN', 'J', 'Q', 'K'])
const state = () => ({ version: 1, mathModelId: 'cipher-protocol-math-v1', bonus: null })
const event = (sequence, type, beforeBoard = board(), afterBoard = board()) => ({ sequence, type, beforeBoard, afterBoard, positions: [], intelStacks: [], drops: [], refillPositions: [], reelMultipliers: [1, 1, 1, 1, 1] })
const outcome = () => ({ spinId: 'receipt-spin', gameId: GAME_ID, mathModelId: 'cipher-protocol-math-v1', wagerCents: 100, isBonusSpin: false, board: board(), reelMultipliers: [1, 1, 1, 1, 1], winCents: 0, winningWays: [], events: [event(0, 'reels-settled'), event(1, 'win-evaluated')], state: state(), receipt: { mathModelId: 'cipher-protocol-math-v1', priorStateVersion: 0, draws: [{ maximumExclusive: 10, value: 2 }] } })
const operation = { operationId: '1234567890abcdef1234567890abcdef', wagerCents: 100 }
const response = () => ({ ...operation, gameId: GAME_ID, mathModelId: 'cipher-protocol-math-v1', balanceCents: 9_900, outcome: outcome(), state: state() })

test('accepts a connected authoritative result and rejects foreign symbols and out-of-grid targets', () => {
  assert.equal(isOutcome(outcome()), true)
  const unknownSymbol = outcome(); unknownSymbol.board[1][2] = 'FAKE_WILD'; assert.equal(isOutcome(unknownSymbol), false)
  const badTarget = outcome(); badTarget.events[0].positions = [{ reel: 5, row: 0 }]; assert.equal(isOutcome(badTarget), false)
  const duplicateTarget = outcome(); duplicateTarget.events[0].positions = [{ reel: 2, row: 1 }, { reel: 2, row: 1 }]; assert.equal(isOutcome(duplicateTarget), false)
})
test('rejects disconnected event snapshots, duplicate ordering and receipt draws outside their bounds', () => {
  const disconnected = outcome(); disconnected.events[1].beforeBoard[0][0] = 'WILD'; assert.equal(isOutcome(disconnected), false)
  const duplicateOrder = outcome(); duplicateOrder.events[1].sequence = 0; assert.equal(isOutcome(duplicateOrder), false)
  const badDraw = outcome(); badDraw.receipt.draws[0].value = 10; assert.equal(isOutcome(badDraw), false)
})
test('binds the reply to the exact operation and locked wager', () => {
  assert.equal(parseSpinReply(response(), operation).outcome.winCents, 0)
  assert.throws(() => parseSpinReply(response(), { ...operation, operationId: 'different-operation' }))
  assert.throws(() => parseSpinReply(response(), { ...operation, wagerCents: 200 }))
})
test('server configuration is required before starting paid play', () => {
  assert.throws(() => parseStateReply({ gameId: GAME_ID, state: state(), enabled: true }))
})
test('hidden bays retain Elite status but cannot secretly carry charge', () => {
  const bonus = { remainingSpins: 8, totalAwardedSpins: 8, wagerCents: 100, totalWinCents: 0, bannedSymbols: [], gadgets: Array.from({ length: 5 }, () => ({ kind: null, charge: 0, elite: true })) }
  assert.equal(isGameState({ ...state(), bonus }), true)
  bonus.gadgets[0].charge = 1; assert.equal(isGameState({ ...state(), bonus }), false)
})

test('optional pre-spin bays preserve exact recovered bonus charge and reject malformed snapshots', () => {
  const reply = response()
  reply.outcome.isBonusSpin = true
  reply.outcome.beforeGadgets = Array.from({ length: 5 }, () => ({ kind: null, charge: 0, elite: false }))
  reply.outcome.beforeGadgets[2] = { kind: 'HACKER', charge: 2, elite: true }
  assert.deepEqual(parseSpinReply(reply, operation).outcome.beforeGadgets, reply.outcome.beforeGadgets)
  for (const malformed of [[], null, reply.outcome.beforeGadgets.slice(1),
    reply.outcome.beforeGadgets.map((g, i) => i === 2 ? { ...g, charge: 3 } : g),
    reply.outcome.beforeGadgets.map((g, i) => i === 2 ? { ...g, charge: 0 } : g),
    reply.outcome.beforeGadgets.map((g, i) => i === 2 ? { ...g, kind: null } : g)]) {
    assert.equal(isOutcome({ ...reply.outcome, beforeGadgets: malformed }), false)
  }
  assert.equal(isOutcome({ ...reply.outcome, isBonusSpin: false }), false, 'cash bays must begin reset')
  reply.outcome.beforeGadgets = Array.from({ length: 5 }, () => ({ kind: null, charge: 0, elite: false }))
  assert.equal(isOutcome({ ...reply.outcome, isBonusSpin: false }), true)
  const legacy = parseSpinReply(response(), operation)
  assert.equal(legacy.outcome.beforeGadgets, undefined, 'missing legacy state must not be invented')
})
test('gravity and Intel stacking require bounded authoritative movement metadata', () => {
  const gravity = event(0, 'symbols-dropped')
  gravity.drops = [{ reel: 2, fromRow: 0, toRow: 3, symbol: 'GRENADE' }]
  gravity.refillPositions = [{ reel: 2, row: 0 }]
  assert.equal(isPresentationEvent(gravity), true)
  gravity.drops[0].toRow = 4; assert.equal(isPresentationEvent(gravity), false)
  const intel = event(0, 'intel-collected'); intel.intelStacks = [{ reel: 1, row: 2, amount: 3 }]
  assert.equal(isPresentationEvent(intel), true)
  intel.intelStacks[0].amount = 4; assert.equal(isPresentationEvent(intel), false)
})

test('extra-spin labels use an optional capped award rather than the scatter target count', () => {
  const awarded = event(0, 'bonus-retriggered')
  awarded.positions = [{ reel: 0, row: 0 }, { reel: 1, row: 0 }, { reel: 2, row: 0 }]
  awarded.awardedSpins = 1
  assert.equal(isPresentationEvent(awarded), true)
  for (const value of [-1, .5, 4, 21, '1']) assert.equal(isPresentationEvent({ ...awarded, awardedSpins: value }), false)
  assert.equal(isPresentationEvent({ ...awarded, type: 'win-evaluated' }), false)
  delete awarded.awardedSpins
  assert.equal(isPresentationEvent(awarded), true, 'legacy omission remains compatible')
})
test('Decoy copy relationships accept two sources for one target without inferring a direction', () => {
  const copied = event(0, 'wilds-copied')
  copied.beforeBoard[1][2] = copied.beforeBoard[3][2] = 'WILD'
  copied.afterBoard[2][2] = 'WILD'
  copied.positions = [{ reel: 2, row: 2 }]
  copied.copyEdges = [{ from: { reel: 1, row: 2 }, to: { reel: 2, row: 2 } }, { from: { reel: 3, row: 2 }, to: { reel: 2, row: 2 } }]
  assert.equal(isPresentationEvent(copied), true)
  copied.copyEdges[0].to.row = 3; assert.equal(isPresentationEvent(copied), false)
  copied.copyEdges[0].to.row = 2
  copied.beforeBoard[1][2] = 'TEN'; assert.equal(isPresentationEvent(copied), false)
  copied.beforeBoard[1][2] = 'WILD'
  copied.afterBoard[2][2] = 'TEN'; assert.equal(isPresentationEvent(copied), false)
  copied.afterBoard[2][2] = 'WILD'
  copied.positions = []; assert.equal(isPresentationEvent(copied), false)
  const older = parseSpinReply(response(), operation)
  assert.deepEqual(older.outcome.events[0].copyEdges, [])
})
test('lost replies retry the same account-bound operation instead of creating another wager', async () => {
  const attempts = []
  const api = createCipherApi(async (_path, init) => {
    attempts.push(init)
    if (attempts.length === 1) throw new TypeError('connection lost after server settlement')
    const sent = JSON.parse(init.body)
    return new Response(JSON.stringify({ ...response(), operationId: sent.operationId }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }, 'isolated-contract-test-account')
  await assert.rejects(api.spin(100))
  const pending = api.pending(); assert.ok(pending)
  await api.recover()
  assert.equal(attempts[0].body, attempts[1].body)
  assert.equal(attempts[1].headers['X-FortuneForge-Expected-Account'], 'isolated-contract-test-account')
  assert.equal(attempts[1].headers['Idempotency-Key'], pending.operationId)
  assert.equal(api.pending(), null)
})
test('an invalid settled reply retains the exact operation for recovery', async () => {
  const api = createCipherApi(async () => new Response('{}', { status: 200 }), 'isolated-invalid-reply-account')
  await assert.rejects(api.spin(100)); assert.ok(api.pending())
})
test('a definitively declined wager does not trap the user in recovery', async () => {
  const api = createCipherApi(async () => new Response(JSON.stringify({ code: 'insufficient_funds', message: 'Insufficient funds' }), { status: 409 }), 'isolated-declined-account')
  await assert.rejects(api.spin(100)); assert.equal(api.pending(), null)
})
