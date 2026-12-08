import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AmazingCatchApi } from '../src/api.mjs';
import { BETS } from '../shared/contract.mjs';

const operationId = 'operation-000000000001';
const board = () => Array.from({ length: 5 }, () => Array.from({ length: 3 }, () => ({ symbol: 3, cashUnits: 0, token: false })));
const session = overrides => ({ gameId: 'amazing-catch', contractVersion: 1, accountId: 'test-player', currency: 'USD',
  balanceCents: 10000, sequence: 0, board: board(), feature: null, bets: [...BETS], csrfToken: 'transport-token', ...overrides });
const round = (command, overrides) => ({ ...session({ sequence: command.expectedSequence + 1 }),
  operationId: command.operationId, roundId: 'server-round', wagerCents: command.wagerCents,
  debitCents: command.wagerCents, winCents: 0, balanceCents: 10000 - command.wagerCents, multiplier: 1,
  waysWinCents: 0, cashWinCents: 0, wheelWinCents: 0, wheel: null, winningCells: [],
  featureEvents: { entered: false, levelUnlocked: false, levelActivated: false, completed: false, capped: false, totalWinCents: 0 },
  ...overrides });
const response = (status, value) => ({ ok: status >= 200 && status < 300, status, json: async () => structuredClone(value) });
function storage() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
}

test('a lost settled reply recovers the same operation without sending a second wager', async () => {
  const saved = storage(); let frozen; let posts = 0;
  const api = new AmazingCatchApi({ storage: saved, randomId: () => operationId, fetchImpl: async (url, options) => {
    if (url.endsWith('/session')) return response(200, session());
    if (url.includes('/operations/')) return frozen ? response(200, frozen) : response(404, { error: 'not-found' });
    const command = JSON.parse(options.body);
    assert.equal(saved.getItem(api.key()) !== null, true, 'intent must be durable before the wager');
    posts++; frozen = round(command); throw new Error('reply lost after settlement');
  } });
  await api.initialize();
  await assert.rejects(api.spin(100), /connection was interrupted/);
  assert.equal(api.pending().operationId, operationId);
  assert.deepEqual(await api.recover(), frozen);
  assert.equal(posts, 1);
  assert.equal(api.pending(), null);
});

test('a prepared operation resumes with exactly the original persisted terms', async () => {
  const saved = storage(); let posts = 0;
  const command = { operationId, wagerCents: 100, expectedSequence: 0 };
  saved.setItem('amazing-catch:pending:v1:test-player', JSON.stringify({ version: 1, accountId: 'test-player', ...command }));
  const api = new AmazingCatchApi({ storage: saved, fetchImpl: async (url, options) => {
    if (url.endsWith('/session')) return response(200, session());
    if (url.includes('/operations/')) return response(200, { status: 'pending', ...command });
    assert.deepEqual(JSON.parse(options.body), command); posts++; return response(200, round(command));
  } });
  const result = await api.initialize();
  assert.equal(result.recoveredRound.operationId, operationId);
  assert.equal(posts, 1);
});

test('server pending intent can recover after local storage was cleared', async () => {
  const command = { operationId, wagerCents: 200, expectedSequence: 0 }; let posts = 0;
  const api = new AmazingCatchApi({ storage: storage(), fetchImpl: async (url, options) => {
    if (url.endsWith('/session')) return response(200, session({ pendingOperationId: operationId }));
    if (url.includes('/operations/')) return response(200, { status: 'pending', ...command });
    assert.deepEqual(JSON.parse(options.body), command); posts++; return response(200, round(command));
  } });
  assert.equal((await api.initialize()).recoveredRound.wagerCents, 200);
  assert.equal(posts, 1);
});

test('changed pending terms are refused and the saved operation is preserved', async () => {
  const saved = storage(); let posts = 0;
  const api = new AmazingCatchApi({ storage: saved, randomId: () => operationId, fetchImpl: async url => {
    if (url.endsWith('/session')) return response(200, session());
    if (url.includes('/operations/')) return response(200, { status: 'pending', operationId, wagerCents: 200, expectedSequence: 0 });
    posts++; throw new Error('must not send a changed wager');
  } });
  await api.initialize();
  await assert.rejects(api.spin(100), /does not match/);
  assert.equal(posts, 0); assert.equal(api.pending().wagerCents, 100);
});

test('only explicit non-admission clears a declined operation', async () => {
  for (const admitted of [false, true, undefined]) {
    const api = new AmazingCatchApi({ storage: storage(), randomId: () => operationId, fetchImpl: async url => {
      if (url.endsWith('/session')) return response(200, session());
      if (url.includes('/operations/')) return response(404, { error: 'not-found' });
      return response(409, { error: 'declined', message: 'Declined', admitted });
    } });
    await api.initialize(); await assert.rejects(api.spin(100), /Declined/);
    assert.equal(api.pending() === null, admitted === false);
  }
});

test('transport CSRF survives round replies that contain only game data', async () => {
  let count = 0;
  const api = new AmazingCatchApi({ storage: storage(), randomId: () => `operation-${String(++count).padStart(12, '0')}`,
    fetchImpl: async (url, options) => {
      if (url.endsWith('/session')) return response(200, session());
      if (url.includes('/operations/')) return response(404, { error: 'not-found' });
      assert.equal(options.headers['X-CSRF-Token'], 'transport-token');
      const reply = round(JSON.parse(options.body)); delete reply.csrfToken; return response(200, reply);
    } });
  await api.initialize(); await api.spin(100); await api.spin(100);
  assert.equal(api.session.sequence, 2);
});

test('invalid server symbols cannot replace the saved authoritative result', async () => {
  const api = new AmazingCatchApi({ storage: storage(), randomId: () => operationId, fetchImpl: async (url, options) => {
    if (url.endsWith('/session')) return response(200, session());
    if (url.includes('/operations/')) return response(404, { error: 'not-found' });
    const result = round(JSON.parse(options.body)); result.board[1][1].symbol = 999;
    return response(200, result);
  } });
  await api.initialize(); await assert.rejects(api.spin(100), /Invalid Amazing Catch reply: symbol/);
  assert.equal(api.pending().operationId, operationId);
  assert.equal(api.session.sequence, 0);
});

test('way highlight metadata must describe the actual paid symbols and award total', async () => {
  const cells = Array.from({ length: 5 }, (_, column) => Array.from({ length: 3 }, (_, row) => [column, row])).flat();
  for (const corruption of ['symbol', 'ways', 'total']) {
    const api = new AmazingCatchApi({ storage: storage(), randomId: () => operationId, fetchImpl: async (url, options) => {
      if (url.endsWith('/session')) return response(200, session());
      if (url.includes('/operations/')) return response(404, { error: 'not-found' });
      const result = round(JSON.parse(options.body), { winCents: 100, waysWinCents: 100,
        balanceCents: 10000, winningCells: cells,
        wayGroups: [{ symbol: corruption === 'symbol' ? 4 : 3, columns: 5,
          ways: corruption === 'ways' ? 1 : 243, winCents: corruption === 'total' ? 101 : 100, cells }] });
      return response(200, result);
    } });
    await api.initialize(); await assert.rejects(api.spin(100), /Invalid Amazing Catch reply: way group/);
    assert.equal(api.pending().operationId, operationId);
  }
});
