import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CASH_UNITS, validateRound, validateSession } from '../shared/contract.mjs';
import { advanceFeature, evaluateBoard, initialBoard, MODEL_PARAMETERS, MODEL_VERSION, presentationExcitement, resolveSpin } from '../backend/engine.mjs';
import { FileStore, MemoryStore } from '../backend/store.mjs';
import { LocalTestWallet, RoundService } from '../backend/service.mjs';
import { createApplication } from '../backend/server.mjs';

const request = (operationId = 'backend-test-operation-0001', expectedSequence = 0, wagerCents = 20) => ({ operationId, expectedSequence, wagerCents });
const quietRng = max => Math.floor(max / 2);
const filledBoard = symbol => Array.from({ length: 5 }, () => Array.from({ length: 3 }, () => ({ symbol, cashUnits: 0, token: false })));
const feature = overrides => ({ featureId: 'unit-test-feature', level: 0, unlockedLevel: 0, remaining: 10,
  lures: 0, wagerCents: 20, totalWinCents: 0, ...overrides });
const temporary = async t => {
  const directory = await mkdtemp(join(tmpdir(), 'amazing-catch-backend-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return join(directory, 'state.json');
};

test('regular symbols pay all 243 ways once at the longest adjacent length', () => {
  const five = evaluateBoard(filledBoard(3), 20);
  assert.equal(five.waysWinCents, 20 * 30 * 243);
  assert.equal(five.winningCells.length, 15);
  const three = filledBoard(3);
  three[3] = filledBoard(4)[0]; three[4] = filledBoard(4)[0];
  assert.equal(evaluateBoard(three, 20).waysWinCents, 20 * 3 * 27);
});

test('regular way groups describe overlapping ways without duplicating their award or cells', () => {
  const board = Array.from({ length: 5 }, () => [3, 3, 4].map(symbol => ({ symbol, cashUnits: 0, token: false })));
  const result = evaluateBoard(board, 20);
  assert.deepEqual(result.wayGroups.map(({ symbol, columns, ways, winCents }) => ({ symbol, columns, ways, winCents })), [
    { symbol: 3, columns: 5, ways: 32, winCents: 19200 },
    { symbol: 4, columns: 5, ways: 1, winCents: 400 },
  ]);
  assert.equal(result.waysWinCents, 19600, 'metadata does not add a second award');
  assert.equal(result.wayGroups.reduce((sum, group) => sum + group.winCents, 0), result.waysWinCents);
  const marked = [];
  for (const group of result.wayGroups) {
    assert.equal(new Set(group.cells.map(cell => cell.join(':'))).size, group.cells.length);
    assert.equal(group.cells.length, group.symbol === 3 ? 10 : 5, 'matching cells are not expanded into duplicated ways');
    for (const [column, row] of group.cells) {
      assert.ok(column >= 0 && column < group.columns && row >= 0 && row < 3);
      assert.equal(board[column][row].symbol, group.symbol);
      marked.push(`${column}:${row}`);
    }
  }
  assert.equal(new Set(marked).size, 15);
  assert.deepEqual(new Set(marked), new Set(result.winningCells.map(cell => cell.join(':'))));
});

test('way groups allocate only the capped way award and omit later zero-credit groups', () => {
  const groupedRng = () => {
    let next = 0;
    return () => [0, 0, 6][next++ % 3];
  };
  const partial = resolveSpin(feature({ totalWinCents: 80500 }), 20, groupedRng());
  assert.equal(partial.winCents, 19500);
  assert.deepEqual(partial.wayGroups.map(group => [group.symbol, group.winCents]), [[3, 19200], [4, 300]]);
  assert.equal(partial.wayGroups.reduce((sum, group) => sum + group.winCents, 0), partial.waysWinCents);
  const trimmed = resolveSpin(feature({ totalWinCents: 99900 }), 20, groupedRng());
  assert.equal(trimmed.winCents, 100);
  assert.deepEqual(trimmed.wayGroups.map(group => [group.symbol, group.ways, group.winCents]), [[3, 32, 100]]);
  assert.equal(trimmed.wayGroups.reduce((sum, group) => sum + group.winCents, 0), trimmed.waysWinCents);
  assert.equal(trimmed.featureEvents.capped, true);
});

test('excitement is a pure credited-award projection without additional draws or changed awards', () => {
  let draws = 0;
  const round = resolveSpin(null, 20, maximum => { draws++; return quietRng(maximum); });
  assert.equal(draws, 16, 'fifteen ordinary cells and the existing token chance are the only draws');
  assert.equal(round.winCents, 19440);
  assert.equal(round.waysWinCents, 19440);
  assert.equal(round.cashWinCents, 0);
  assert.equal(round.debitCents, 20);
  assert.equal(round.wheel, null);
  assert.deepEqual(round.excitement, { type: 'big-win', reel: 4, level: 3, positions: [[4, 0], [4, 1], [4, 2]] });
  const base = { wayGroups: [{ columns: 4 }], winningCells: [[0, 0], [3, 0], [3, 2]],
    wagerCents: 20, waysWinCents: 300, cashWinCents: 0 };
  for (const [award, level] of [[300, 1], [600, 2], [1200, 3]])
    assert.deepEqual(presentationExcitement({ ...base, waysWinCents: award }),
      { type: 'big-win', reel: 3, level, positions: [[3, 0], [3, 2]] });
  assert.equal(presentationExcitement({ ...base, waysWinCents: 299 }), undefined);
  assert.equal(presentationExcitement({ ...base, wayGroups: [], cashWinCents: 100000 }), undefined);
});

test('cash ways sum each fish once rather than multiplying overlapping ways', () => {
  const board = initialBoard();
  let unit = 0;
  for (const [column, row] of [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0]])
    board[column][row] = { symbol: 11, cashUnits: CASH_UNITS[unit++], token: false };
  assert.equal(evaluateBoard(board, 20).cashWinCents, 160);
  board[1] = initialBoard()[1];
  assert.equal(evaluateBoard(board, 20).cashWinCents, 0, 'a gap on reel two breaks the left-starting chain');
});

test('feature collector on reel five collects disconnected fish once at the active multiplier', () => {
  const board = initialBoard();
  board[0][0] = { symbol: 11, cashUnits: 1, token: false };
  board[3][1] = { symbol: 11, cashUnits: 200, token: false };
  board[4][2] = { symbol: 2, cashUnits: 0, token: false };
  assert.equal(evaluateBoard(board, 20, 3, true).cashWinCents, 6030);
  assert.equal(evaluateBoard(board, 20, 1, false).cashWinCents, 0);
});

test('lures unlock queued levels and award five spins only when the next level activates', () => {
  const unlocked = advanceFeature(feature({ remaining: 2, lures: 3 }), 6, 100, false);
  assert.equal(unlocked.feature.unlockedLevel, 2);
  assert.equal(unlocked.feature.level, 0);
  assert.equal(unlocked.feature.remaining, 1);
  assert.equal(unlocked.levelUnlocked, true);
  assert.equal(unlocked.levelActivated, false);
  const activated = advanceFeature(unlocked.feature, 0, 0, false);
  assert.equal(activated.feature.level, 1);
  assert.equal(activated.feature.remaining, 5);
  assert.equal(activated.levelActivated, true);
  const next = advanceFeature({ ...activated.feature, remaining: 1 }, 0, 0, false);
  assert.equal(next.feature.level, 2);
  assert.equal(next.feature.remaining, 5);
  assert.equal(advanceFeature(feature({ remaining: 1 }), 0, 0, false).feature, null);
});

test('paid entry has three odd-reel scatters, ten locked spins and no simultaneous wheel', () => {
  const result = resolveSpin(null, 20, max => max - 1);
  assert.equal(result.featureEvents.entered, true);
  assert.equal(result.feature.remaining, 10);
  assert.equal(result.feature.wagerCents, 20);
  assert.equal(result.debitCents, 20);
  assert.equal(result.wheel, null);
  assert.deepEqual(result.board.map(column => column.filter(cell => cell.symbol === 0).length), [1, 0, 1, 0, 1]);
  assert.equal(result.feature.totalWinCents, result.winCents, 'trigger spin contributes to the whole-game cap');
});

test('5000x cap includes previous feature wins and terminates the remaining feature', () => {
  const result = resolveSpin(feature({ level: 4, unlockedLevel: 4, totalWinCents: 99999 }), 20, () => 0);
  assert.equal(result.winCents, 1);
  assert.equal(result.feature, null);
  assert.equal(result.featureEvents.totalWinCents, 100000);
  assert.equal(result.featureEvents.capped, true);
  assert.equal(result.featureEvents.completed, true);
  assert.equal(result.debitCents, 0);
  assert.equal(result.wheel, null);
});

test('bonus tokens attach only to low-paying symbols; no eligible position means no wheel', () => {
  const absent = resolveSpin(null, 20, () => 0);
  assert.equal(absent.board.flat().filter(cell => cell.token).length, 0);
  assert.equal(absent.wheel, null);
  const attached = resolveSpin(null, 20, max => [90, 12].includes(max) ? 0 : Math.floor(max / 2));
  const tokens = attached.board.flat().filter(cell => cell.token);
  assert.equal(tokens.length, 1);
  assert.ok(tokens.every(cell => cell.symbol >= 7 && cell.symbol <= 10));
  assert.equal(attached.wheel?.prize, 'BIG');
});

test('production crypto sampling uses only the legal cash bank and immutable model parameters', () => {
  let observedFish = 0;
  for (let spin = 0; spin < 250; spin++) {
    const result = resolveSpin(null, 20);
    result.board.flat().forEach(cell => {
      if (cell.symbol === 11) { observedFish++; assert.ok(CASH_UNITS.includes(cell.cashUnits)); }
    });
  }
  assert.ok(observedFish > 0, 'the ordinary model generates cash fish');
  assert.ok(Object.isFrozen(MODEL_PARAMETERS));
  for (const name of ['regularWeights', 'cashWeights', 'wheelWeights']) {
    assert.ok(Object.isFrozen(MODEL_PARAMETERS[name]));
    assert.ok(MODEL_PARAMETERS[name].every(Object.isFrozen));
  }
});

test('paid round settlement, concurrent retries and old replay debit exactly once', async () => {
  const store = new MemoryStore(); let draws = 0;
  const service = new RoundService({ store, randomInt: max => { draws++; return quietRng(max); } });
  const before = validateSession(await service.session('test-account'));
  const replies = await Promise.all(Array.from({ length: 6 }, () => service.spin('test-account', request())));
  for (const reply of replies) {
    assert.deepEqual(reply, replies[0]); validateRound(reply, request().operationId, 0);
  }
  const firstDraws = draws;
  assert.equal(Object.keys(store.document.walletReceipts).length, 1);
  assert.equal(replies[0].balanceCents, before.balanceCents - 20 + replies[0].winCents);
  await service.spin('test-account', request('backend-test-operation-0002', 1));
  const historical = await service.spin('test-account', request());
  assert.deepEqual(historical, replies[0]);
  assert.equal((await service.session('test-account')).sequence, 2);
  assert.equal(draws, firstDraws * 2, 'replay does not draw again');
  await assert.rejects(service.spin('test-account', request(undefined, 0, 40)), error => error.code === 'operation-conflict' && error.admitted === true);
  await assert.rejects(service.spin('test-account', request('backend-test-operation-0003', 0)), error => error.code === 'stale-sequence' && error.admitted === false);
});

test('prepared outcome survives settlement interruption, restart and lost successful reply', async t => {
  const path = await temporary(t); let draws = 0;
  class InterruptedWallet extends LocalTestWallet { settle() { throw new Error('Isolated simulated transport interruption.'); } }
  const interrupted = new RoundService({ store: new FileStore(path), wallet: new InterruptedWallet(),
    randomInt: max => { draws++; return quietRng(max); } });
  await assert.rejects(interrupted.spin('test-account', request()), error => error.admitted === true);
  const pending = await interrupted.operation('test-account', request().operationId);
  assert.equal(pending.status, 'pending');
  const frozen = JSON.parse(await readFile(path, 'utf8')).operations[`test-account:${request().operationId}`].outcome;
  const resumed = new RoundService({ store: new FileStore(path), randomInt: () => { throw new Error('A retry must not draw.'); } });
  const settled = await resumed.spin('test-account', request());
  assert.deepEqual(settled.board, frozen.board);
  assert.ok(draws > 0);
  const restarted = new RoundService({ store: new FileStore(path) });
  assert.deepEqual(await restarted.operation('test-account', request().operationId), settled, 'a lost HTTP reply is recoverable by operation ID');
  assert.deepEqual(await restarted.spin('test-account', request()), settled);
  assert.equal(Object.keys(JSON.parse(await readFile(path, 'utf8')).walletReceipts).length, 1);
});

test('ordinary reload restores the settled board, sequence, balance and last win from disk', async t => {
  const path = await temporary(t);
  const first = new RoundService({ store: new FileStore(path), randomInt: quietRng });
  const round = await first.spin('test-account', request());
  assert.ok(round.winCents > 0, 'the deterministic paid test round has a visible win');
  const restarted = new RoundService({ store: new FileStore(path), wallet: new LocalTestWallet(1) });
  const restored = await restarted.session('test-account');
  assert.equal(restored.sequence, round.sequence);
  assert.equal(restored.balanceCents, round.balanceCents);
  assert.deepEqual(restored.board, round.board);
  assert.equal(restored.lastWinCents, round.winCents);
  assert.deepEqual(await restarted.operation('test-account', request().operationId), round);
});

test('historical replies without optional way groups replay unchanged without another draw or settlement', async () => {
  const store = new MemoryStore();
  const current = new RoundService({ store, randomInt: quietRng });
  const round = await current.spin('test-account', request());
  assert.ok(round.wayGroups.length > 0);
  const historical = structuredClone(round);
  delete historical.wayGroups;
  delete historical.excitement;
  await store.transaction(document => {
    const operation = document.operations[`test-account:${request().operationId}`];
    operation.reply = historical;
    delete operation.outcome.wayGroups;
    delete operation.outcome.excitement;
  });
  const restarted = new RoundService({ store, randomInt: () => { throw new Error('Historical replay cannot choose a new outcome.'); } });
  assert.deepEqual(await restarted.spin('test-account', request()), historical);
  assert.deepEqual(await restarted.operation('test-account', request().operationId), historical);
  validateRound(historical, request().operationId, 0);
  assert.equal(Object.keys(store.document.walletReceipts).length, 1);
});

test('pending rounds block replacement operations; illegal wagers never create an operation', async () => {
  const store = new MemoryStore();
  class InterruptedWallet extends LocalTestWallet { settle() { throw new Error('Test interruption.'); } }
  const service = new RoundService({ store, wallet: new InterruptedWallet(), randomInt: quietRng });
  await assert.rejects(service.spin('test-account', request()));
  await assert.rejects(service.spin('test-account', request('backend-test-replacement-0001')), error => error.code === 'pending-operation' && error.admitted === false);
  assert.equal(Object.keys(store.document.operations).length, 1);
  const cleanStore = new MemoryStore();
  const poor = new RoundService({ store: cleanStore, wallet: new LocalTestWallet(0), randomInt: () => { throw new Error('Must not draw.'); } });
  await assert.rejects(poor.spin('test-account', request()), error => error.code === 'insufficient-funds' && error.admitted === false);
  await assert.rejects(poor.spin('test-account', request(undefined, 0, 21)), error => error.code === 'invalid-round' && error.admitted === false);
  assert.equal(Object.keys(cleanStore.document.operations).length, 0);
});

test('persisted feature wager and state remain authoritative after reload', async () => {
  const store = new MemoryStore();
  const service = new RoundService({ store, randomInt: quietRng });
  await service.session('test-account');
  await store.transaction(document => { document.accounts['test-account'].feature = feature({ remaining: 1 }); });
  await assert.rejects(service.spin('test-account', request(undefined, 0, 40)), error => error.code === 'feature-wager-locked');
  const spin = await service.spin('test-account', request());
  assert.equal(spin.debitCents, 0);
  assert.equal(spin.featureEvents.completed, true);
  assert.equal(spin.feature, null);
  const unknown = new MemoryStore();
  await unknown.transaction(document => { document.accounts['test-account'] = { ...new LocalTestWallet().createAccount('test-account'), modelVersion: 'future-version' }; });
  await assert.rejects(new RoundService({ store: unknown }).session('test-account'), error => error.code === 'math-version-unavailable');
});

test('corrupt persisted data is rejected rather than replaced', async t => {
  const path = await temporary(t);
  await writeFile(path, '{broken');
  await assert.rejects(new RoundService({ store: new FileStore(path) }).session('test-account'));
  assert.equal(await readFile(path, 'utf8'), '{broken');
});

test('HTTP cookie, CSRF, origin, input limits and recovery use the real round service', async t => {
  const store = new MemoryStore();
  const service = new RoundService({ store, randomInt: quietRng });
  const application = await createApplication({ port: 0, store, service, frontend: false });
  const origin = await application.listen();
  t.after(() => application.close());
  const first = await fetch(`${origin}/api/session`);
  const sessionCookie = first.headers.get('set-cookie').split(';')[0];
  assert.match(first.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  const session = validateSession(await first.json());
  assert.equal(session.mathModel, MODEL_VERSION); assert.equal(session.rtp, null); assert.equal(session.paytable[3][5], 30);
  const post = (body, headers = {}) => fetch(`${origin}/api/rounds`, { method: 'POST', headers: {
    Cookie: sessionCookie, Origin: origin, 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrfToken, ...headers,
  }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  assert.equal((await fetch(`${origin}/api/operations/${request().operationId}`)).status, 401);
  assert.equal((await post(request(), { Origin: 'https://unrelated.invalid' })).status, 403);
  assert.equal((await post(request(), { 'X-CSRF-Token': 'wrong' })).status, 403);
  assert.equal((await post(' '.repeat(4097))).status, 413);
  const invalid = await post(request(undefined, 0, 21));
  assert.equal(invalid.status, 400); assert.equal((await invalid.json()).admitted, false);
  const response = await post(request()); assert.equal(response.status, 200);
  const reply = validateRound(await response.json(), request().operationId, 0);
  const recovery = await fetch(`${origin}/api/operations/${request().operationId}`, { headers: { Cookie: sessionCookie } });
  assert.deepEqual(await recovery.json(), reply);
  const stale = await post(request('backend-test-stale-operation-0001', 0));
  assert.equal(stale.status, 409); assert.equal((await stale.json()).admitted, false);
  const missing = await fetch(`${origin}/api/operations/backend-test-missing-operation`, { headers: { Cookie: sessionCookie } });
  assert.equal(missing.status, 404); assert.equal((await missing.json()).error, 'not-found');
});
