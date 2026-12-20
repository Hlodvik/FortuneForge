import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { evaluateBoard, generateBoard, resolveBoard } from '../server/engine.mjs';
import { createGameService, accountScope } from '../server/service.mjs';
import { PROFILE } from '../server/profile.mjs';
import { derivePresentation } from '../server/presentation.mjs';
import { validateBoard, validateRound, validateSession, MONEY_MULTIPLIERS, NAMED_PRIZES, WAGER_OPTIONS, MATH_PROFILE_ID } from '../shared/contract.mjs';

const identity = { accountId: 'isolated-test-account', currency: 'ZAR' };
const tokenRng = max => max === 60 ? 0 : max >= 124 && max <= 128 ? 122 : max - 1;
const noTrigger = max => max - 1;
const boardOf = symbol => Array.from({ length: 6 }, () => Array.from({ length: 4 }, () => ({ symbol })));
const feature = (active, remaining = 10) => ({ active, remaining, played: 0, wagerMinor: 100, totalWinMinor: 0, capRemainingMinor: 500000 });
function memoryPorts() {
  const accounts = new Map(), ledger = new Map(), locks = new Map(); let balance = 10000, walletCalls = 0, failAfterCommit = false;
  const store = {
    async read(id) { return structuredClone(accounts.get(id)); },
    async write(id, state) { accounts.set(id, structuredClone(state)); },
    async withLock(id, callback) {
      const previous = locks.get(id) ?? Promise.resolve();
      const current = previous.catch(() => {}).then(callback); locks.set(id, current);
      try { return await current; } finally { if (locks.get(id) === current) locks.delete(id); }
    },
  };
  const wallet = {
    async getBalance() { return balance; },
    async settle(intent) {
      walletCalls++;
      if (ledger.has(intent.operationId)) {
        const previous = ledger.get(intent.operationId);
        assert.deepEqual(previous.intent, intent, 'wallet idempotency terms must remain identical');
        return structuredClone(previous.reply);
      }
      if (balance < intent.wagerMinor) throw Object.assign(new Error('Insufficient funds'), { code: 'insufficient-funds' });
      balance += intent.winMinor - intent.wagerMinor;
      const reply = { balanceMinor: balance }; ledger.set(intent.operationId, { intent: structuredClone(intent), reply });
      if (failAfterCommit) { failAfterCommit = false; throw new Error('Lost wallet confirmation'); }
      return structuredClone(reply);
    },
  };
  return { store, wallet, accounts, ledger, get walletCalls() { return walletCalls; }, get balance() { return balance; }, set balance(value) { balance = value; }, loseWalletConfirmation() { failAfterCommit = true; } };
}
const command = (expectedRevision = 0, wagerMinor = 100) => ({ requestId: randomUUID(), expectedRevision, wagerMinor, accountScope: accountScope(identity.accountId) });

test('three-tier v2 weights preserve money frequency and uncapped mean exactly', () => {
  assert.equal(MATH_PROFILE_ID, 'acpc-custom-v2');
  assert.deepEqual(NAMED_PRIZES, { big: 21.25, huge: 120, giant: 3800 });
  const total = PROFILE.moneyWeights.reduce((sum, [, weight]) => sum + weight, 0);
  const named = PROFILE.moneyWeights.filter(([value]) => Object.values(NAMED_PRIZES).includes(value));
  assert.equal(total, 790000);
  assert.equal(named.reduce((sum, [, weight]) => sum + weight, 0), total / 100);
  assert.equal(named.at(-1)[1], total / 10000);
  assert.equal(PROFILE.moneyWeights.reduce((sum, [value, weight]) => sum + value * 4 * weight, 0), 9764400);
  assert.equal(named.reduce((sum, [value, weight]) => sum + value * 4 * weight, 0), 2812400);
});

test('every money draw boundary settles exactly at every supported wager', () => {
  let lower = 0;
  for (const [multiplier, weight] of PROFILE.moneyWeights) {
    for (const ticket of [lower, lower + weight - 1]) for (const wagerMinor of WAGER_OPTIONS) {
      const board = generateBoard({ wagerMinor, feature: feature(['cashReel']) }, max =>
        max === 4 ? 0 : max === 790000 ? ticket : max - 1);
      const cashColumn = board[1];
      const prize = Object.entries(NAMED_PRIZES).find(([, value]) => value === multiplier)?.[0];
      for (const cell of cashColumn) {
        assert.equal(cell.symbol, 30);
        assert.equal(cell.moneyMinor, wagerMinor * multiplier);
        assert.equal(Number.isSafeInteger(cell.moneyMinor), true);
        assert.equal(cell.prize, prize);
      }
    }
    lower += weight;
  }
});

test('fractional BIG value uses the normal paid settlement and frozen replay', async () => {
  const ports = memoryPorts(); let symbolDraw = 0, draws = 0;
  const rng = max => {
    draws++;
    if (max === 790000) return 782100;
    if (max === 60) return max - 1;
    const cell = symbolDraw++;
    return cell === 0 ? 112 : cell === 20 ? max - 1 : 123;
  };
  const service = createGameService({ ...ports, rng });
  const session = validateSession(await service.getGame(identity));
  assert.deepEqual(session.moneyPrizes, { values: [1, 2, 3, 4, 5, 7, 10], big: 21.25, huge: 120, giant: 3800 });
  assert.throws(() => validateSession({ ...session, moneyPrizes: { ...session.moneyPrizes, big: 21 } }), /named prize/);
  assert.throws(() => validateSession({ ...session, moneyPrizes: { ...session.moneyPrizes, mini: 15 } }), /identifiers/);
  const intent = command(0, 20);
  const round = validateRound(await service.play(identity, intent));
  assert.deepEqual(round.board[0][0], { symbol: 30, moneyMinor: 425, prize: 'big' });
  assert.equal(round.money.awardMinor, 425); assert.equal(round.winMinor, 425);
  assert.equal(round.debitedMinor, 20); assert.equal(ports.balance, 10405);
  const frozenDraws = draws;
  assert.deepEqual(await service.getRound(identity, intent.requestId), round);
  assert.deepEqual(await service.play(identity, intent), round);
  assert.equal(draws, frozenDraws); assert.equal(ports.walletCalls, 1);
  for (const prize of ['mini', 'minor', 'major', 'mega']) {
    const board = structuredClone(round.board); board[0][0].prize = prize;
    assert.throws(() => validateBoard(board), /Unknown prize/);
  }
  const corrupt = structuredClone(round); corrupt.board[0][0].moneyMinor++;
  assert.throws(() => validateRound(corrupt), /denomination/);
});

test('regular ways multiply physical matches and substitute wilds without double awards', () => {
  const board = boardOf(22);
  board[0][0] = { symbol: 3 }; board[0][1] = { symbol: 3 };
  board[1][0] = { symbol: 3 }; board[1][1] = { symbol: 1 };
  board[2][2] = { symbol: 3 };
  const { wins } = evaluateBoard(board, 100);
  assert.equal(wins.length, 1); assert.equal(wins[0].ways, 4); assert.equal(wins[0].count, 3); assert.equal(wins[0].winMinor, 200);
  assert.equal(wins[0].cells.length, 5);
});

test('money is collected once per collector; ways do not multiply money awards', () => {
  const board = boardOf(22);
  board[0][0] = { symbol: 30, moneyMinor: 500 }; board[2][2] = { symbol: 30, moneyMinor: 2125, prize: 'big' };
  board[5][0] = { symbol: 2 }; board[1][3] = { symbol: 2 };
  const result = resolveBoard({ board, wagerMinor: 100, feature: feature(['multiCollect']) }, noTrigger);
  assert.equal(result.money.totalMinor, 2625); assert.equal(result.money.awardMinor, 5250); assert.equal(result.winMinor, 5250);
});

test('base entry combines every visible token and awards exactly ten spins', () => {
  const board = boardOf(22); board[0][0] = { symbol: 20 }; board[1][0] = { symbol: 21 };
  const result = resolveBoard({ board, wagerMinor: 100 }, () => 0);
  assert.equal(result.bonusAwarded, 10); assert.equal(result.featureAfter.remaining, 10);
  assert.deepEqual([...result.featureAfter.active].sort(), ['cashReel', 'giantReels', 'multiCollect']);
});

test('at most one new feature activates per bonus spin and adds three spins', () => {
  const board = boardOf(22); board[0][0] = { symbol: 20 }; board[1][0] = { symbol: 21 };
  const result = resolveBoard({ board, wagerMinor: 100, feature: feature(['giantReels'], 1) }, () => 0);
  assert.equal(result.bonusAdded, 3); assert.equal(result.featureAfter.remaining, 3);
  assert.equal(result.featureAfter.active.length, 2);
  assert.equal(new Set(result.tokens.filter(t => t.activated).map(t => t.feature)).size, 1);
});

test('an active token may add three spins; completion returns to the paid game', () => {
  const input = { board: boardOf(21), wagerMinor: 100, feature: feature(['giantReels'], 1) };
  const extension = resolveBoard(input, () => 0);
  assert.equal(extension.featureAfter.remaining, 3); assert.equal(extension.bonusAdded, 3);
  const end = resolveBoard(input, noTrigger);
  assert.equal(end.featureAfter, null); assert.equal(end.bonusComplete, true); assert.equal(end.debitedMinor, 0);
});

test('combined Giant Reels, Cash Reel and Multi-Collect use the production generator', () => {
  let seed = 139;
  const rng = max => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % max);
  let foundOffReelCollector = false;
  for (let i = 0; i < 100; i++) {
    const board = generateBoard({ wagerMinor: 100, feature: feature(['giantReels', 'cashReel', 'multiCollect']) }, rng);
    assert.equal(board.length, 6); assert.ok(board.every(column => column.length === 6));
    assert.ok(board.slice(1, 5).some(column => column.every(cell => cell.symbol === 30)));
    assert.ok(board[0].every(cell => cell.symbol !== 1));
    for (const column of board) for (const cell of column) if (cell.symbol === 30) assert.ok(MONEY_MULTIPLIERS.includes(cell.moneyMinor / 100));
    foundOffReelCollector ||= board.slice(0, 5).some(column => column.some(cell => cell.symbol === 2));
  }
  assert.equal(foundOffReelCollector, true);
});

test('the 5000x paid-game cap allocates components and ends a capped feature', () => {
  const board = boardOf(22);
  for (let c = 0; c < 3; c++) board[c][0] = { symbol: 3 };
  board[4][0] = { symbol: 30, moneyMinor: 380000, prize: 'giant' };
  board[4][1] = { symbol: 30, moneyMinor: 380000, prize: 'giant' }; board[5][0] = { symbol: 2 };
  const base = resolveBoard({ board, wagerMinor: 100 }, noTrigger);
  assert.equal(base.winMinor, 500000); assert.equal(base.money.awardMinor, 499950); assert.equal(base.capReached, true);
  const bonus = resolveBoard({ board, wagerMinor: 100, feature: { ...feature(['multiCollect']), totalWinMinor: 499980, capRemainingMinor: 20 } }, noTrigger);
  assert.equal(bonus.winMinor, 20); assert.equal(bonus.wins[0].winMinor, 20); assert.equal(bonus.money.awardMinor, 0); assert.equal(bonus.featureAfter, null);
  assert.equal(bonus.bonusTotalMinor, 500000);
});

test('settlement, exact replay, stale revisions and identifier conflicts preserve one debit', async () => {
  const ports = memoryPorts(); const service = createGameService({ ...ports, rng: tokenRng });
  const intent = command(); const round = validateRound(await service.play(identity, intent));
  assert.equal(round.debitedMinor, 100); assert.equal(ports.balance, 9900);
  assert.deepEqual(await service.play(identity, intent), round); assert.deepEqual(await service.getRound(identity, intent.requestId), round);
  assert.equal(ports.walletCalls, 1);
  await assert.rejects(service.play(identity, { ...intent, wagerMinor: 200 }), { error: 'request-conflict', admitted: false });
  await assert.rejects(service.play(identity, command(0)), { error: 'stale-revision', admitted: false });
  await assert.rejects(service.getRound({ accountId: 'another-account', currency: 'ZAR' }, intent.requestId), { error: 'not-found' });
  await assert.rejects(service.play({ accountId: 'another-account', currency: 'ZAR' }, intent), { error: 'account-mismatch', admitted: false });
});

test('concurrent duplicate requests freeze one outcome and one wallet settlement', async () => {
  const ports = memoryPorts(); let draws = 0;
  const service = createGameService({ ...ports, rng: max => { draws++; return tokenRng(max); } }); const intent = command();
  const [a, b] = await Promise.all([service.play(identity, intent), service.play(identity, intent)]);
  assert.deepEqual(a, b); assert.equal(ports.walletCalls, 1); assert.equal(draws, 25);
});

test('lost wallet confirmation recovers the frozen pending result after service restart', async () => {
  const ports = memoryPorts(); ports.loseWalletConfirmation(); const intent = command();
  await assert.rejects(createGameService({ ...ports, rng: tokenRng }).play(identity, intent), { error: 'settlement-pending', admitted: true });
  assert.equal(ports.balance, 9900);
  const restarted = createGameService({ ...ports, rng: () => { throw new Error('Recovery must not redraw'); } });
  const pending = await restarted.getGame(identity); assert.equal(pending.pendingRequestId, intent.requestId); assert.equal(pending.revision, 0);
  const round = await restarted.getRound(identity, intent.requestId);
  assert.equal(round.revision, 1); assert.equal(ports.balance, 9900); assert.equal(ports.ledger.size, 1);
});

test('lost final persistence after wallet execution recovers without a second effect', async () => {
  const ports = memoryPorts(); let writes = 0; const durableWrite = ports.store.write;
  ports.store.write = async (...args) => { if (++writes === 2) throw new Error('Disk interruption'); return durableWrite(...args); };
  const intent = command(); await assert.rejects(createGameService({ ...ports, rng: tokenRng }).play(identity, intent), { error: 'settlement-pending', admitted: true });
  const resumed = createGameService({ ...ports, rng: () => { throw new Error('No redraw'); } });
  const round = await resumed.getRound(identity, intent.requestId);
  assert.equal(round.revision, 1); assert.equal(ports.balance, 9900); assert.equal(ports.ledger.size, 1);
});

test('an ambiguous prepared-intent write is recoverable and never falsely reported unadmitted', async () => {
  const ports = memoryPorts(); const save = ports.store.write; let interrupted = false;
  ports.store.write = async (...args) => { await save(...args); if (!interrupted) { interrupted = true; throw new Error('Write committed but acknowledgement lost'); } };
  const intent = command(); const service = createGameService({ ...ports, rng: tokenRng });
  await assert.rejects(service.play(identity, intent), { error: 'persistence-pending', admitted: true });
  assert.equal(ports.walletCalls, 0);
  const reply = await service.getRound(identity, intent.requestId);
  assert.equal(reply.revision, 1); assert.equal(ports.ledger.size, 1);
});

test('features persist through a durable file-store reconstruction and consume no further wager', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'acpc-server-test-')); t.after(() => rm(directory, { recursive: true, force: true }));
  const ports = memoryPorts(); const file = join(directory, 'isolated-state.json');
  function diskStore() {
    return { withLock: ports.store.withLock, async read() { try { return JSON.parse(await readFile(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return undefined; throw e; } }, async write(_id, state) { const temporary = `${file}.pending`; await writeFile(temporary, JSON.stringify(state)); await rename(temporary, file); } };
  }
  const first = createGameService({ wallet: ports.wallet, store: diskStore(), rng: tokenRng }); const entry = await first.play(identity, command());
  assert.equal(entry.featureAfter.remaining, 10);
  const restarted = createGameService({ wallet: ports.wallet, store: diskStore(), rng: tokenRng });
  const session = validateSession(await restarted.getGame(identity));
  assert.equal(session.feature.remaining, 10); assert.deepEqual(session.lastRound, entry);
  await assert.rejects(restarted.play(identity, command(1, 200)), { error: 'wager-locked', admitted: false });
  const bonus = await restarted.play(identity, command(1)); assert.equal(bonus.debitedMinor, 0); assert.equal(bonus.rows, 6); assert.equal(bonus.featureAfter.remaining, 9); assert.equal(ports.balance, 9900);
});

test('insufficient funds and invalid intents have no admission or RNG effect', async () => {
  const ports = memoryPorts(); ports.balance = 0;
  const service = createGameService({ ...ports, rng: () => { throw new Error('No outcome before admission'); } });
  await assert.rejects(service.play(identity, command()), { error: 'insufficient-funds', admitted: false });
  await assert.rejects(service.play(identity, { ...command(), winMinor: 500000 }), { error: 'invalid-request', admitted: false });
  assert.equal(ports.walletCalls, 0); assert.equal(ports.accounts.size, 0);
});

test('model parameters are deeply frozen and wire validation rejects corrupted awards', async () => {
  assert.equal(Object.isFrozen(PROFILE.moneyWeights[0]), true); assert.equal(Object.isFrozen(PROFILE.payPercent[3]), true);
  const ports = memoryPorts(); const round = await createGameService({ ...ports, rng: tokenRng }).play(identity, command());
  assert.throws(() => validateRound({ ...round, winMinor: round.winMinor + 1 }), /components/);
  assert.throws(() => validateRound({ ...round, rows: 6 }), /dimensions/);
});

test('anticipation is a deterministic projection of credited awards with no outcome or RNG change', async () => {
  const board = boardOf(22);
  board[0][0] = { symbol: 30, moneyMinor: 2125, prize: 'big' }; board[5][0] = { symbol: 2 };
  let draws = 0;
  const round = resolveBoard({ board, wagerMinor: 100 }, max => { draws++; return max - 1; });
  assert.equal(draws, 1, 'Only the existing base token gate consumes a draw');
  assert.equal(round.winMinor, 2125); assert.equal(round.money.awardMinor, 2125); assert.equal(round.featureAfter, null);
  assert.deepEqual(round.presentation, { excitement: [{ type: 'BigWin', reel: 5, level: 1, symbolPositions: [[0, 0]] }] });
  const frozen = structuredClone(round);
  assert.deepEqual(derivePresentation(round), derivePresentation(round));
  assert.deepEqual(round, frozen, 'Projection cannot mutate paid results'); assert.equal(draws, 1);
  const ports = memoryPorts(); const service = createGameService({ ...ports, rng: () => 0 });
  const paid = await service.play(identity, command());
  assert.deepEqual(paid.presentation.excitement.map(cue => [cue.reel, cue.level]), [[2, 1], [3, 2], [4, 3], [5, 4]]);
  for (const cue of paid.presentation.excitement) assert.ok(cue.symbolPositions.every(([column]) => column < cue.reel));
  assert.deepEqual(await service.getRound(identity, paid.requestId), paid, 'Replays retain frozen annotations');
  const legacy = structuredClone(paid); delete legacy.presentation;
  assert.equal(validateRound(legacy), legacy, 'Historical replies without metadata remain valid');
  assert.throws(() => validateRound({ ...paid, presentation: { excitement: [{ type: 'BigWin', reel: 2, level: 1, symbolPositions: [[2, 0]] }] } }), /previously landed/);
  assert.throws(() => validateRound({ ...paid, presentation: { excitement: [{ type: 'BigWin', reel: 2, level: 6, symbolPositions: [[0, 0]] }] } }), /level/);
});
