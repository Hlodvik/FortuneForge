import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameApi, GameApiError } from '../client/src/api.mjs';
import { createGameService } from '../server/index.mjs';

async function productionFixture() {
  const states = new Map(), operations = new Map(); let balanceMinor = 1000000;
  const service = createGameService({
    store: {
      withLock: async (_id, callback) => callback(),
      read: async id => structuredClone(states.get(id) ?? null),
      write: async (id, value) => { states.set(id, structuredClone(value)); },
    },
    wallet: {
      getBalance: async () => balanceMinor,
      settle: async operation => {
        if (!operations.has(operation.operationId)) {
          balanceMinor += operation.winMinor - operation.wagerMinor;
          operations.set(operation.operationId, { balanceMinor });
        }
        return operations.get(operation.operationId);
      },
    },
  });
  const identity = { accountId: 'isolated-api-account', currency: 'USD' };
  const session = await service.getGame(identity);
  const intent = { requestId: 'client-api-round-00001', wagerMinor: 100, expectedRevision: 0, accountScope: session.accountScope };
  return { service, identity, session, intent, operations };
}
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });

test('client sends player intent and accepts the production contract', async () => {
  const f = await productionFixture(); const requests = [];
  const api = createGameApi(async (url, options) => {
    requests.push({ url, options });
    return url.endsWith('/game') ? json(f.session) : json(await f.service.play(f.identity, JSON.parse(options.body)));
  });
  assert.equal((await api.getGame()).accountScope, f.session.accountScope);
  const round = await api.play(f.intent);
  assert.equal(round.requestId, f.intent.requestId);
  assert.equal(round.debitedMinor, 100);
  assert.deepEqual(JSON.parse(requests[1].options.body), f.intent);
  assert.equal(requests[1].options.method, 'POST');
  assert.equal(f.operations.size, 1);
});

test('lost confirmation remains ambiguous and historical recovery settles no second wager', async () => {
  const f = await productionFixture();
  const api = createGameApi(async (url, options) => {
    if (options.method === 'POST') {
      await f.service.play(f.identity, JSON.parse(options.body));
      throw new TypeError('Connection closed after settlement');
    }
    return json(await f.service.getRound(f.identity, f.intent.requestId));
  });
  await assert.rejects(api.play(f.intent), error => error instanceof GameApiError && error.admitted === null);
  const recovered = await api.getRound(f.intent.requestId);
  assert.equal(recovered.requestId, f.intent.requestId);
  assert.equal(f.operations.size, 1);
});

test('valid-looking reply from a different request or account cannot be accepted', async () => {
  const f = await productionFixture();
  const round = await f.service.play(f.identity, f.intent);
  for (const changed of [
    { ...round, requestId: 'another-client-request-1' },
    { ...round, accountScope: 'a'.repeat(64) },
    { ...round, previousRevision: 3, revision: 4 },
  ]) {
    const api = createGameApi(async () => json(changed));
    await assert.rejects(api.play(f.intent), error => error.code === 'invalid-response' && error.admitted === null);
  }
  const api = createGameApi(async () => json(round));
  await assert.rejects(api.getRound('different-history-request'), { code: 'invalid-response' });
});

test('malformed successful output cannot authorize another wager', async () => {
  const api = createGameApi(async () => json({ revision: 1, balanceMinor: 1000 }));
  await assert.rejects(api.getGame(), error => error.code === 'invalid-response' && error.admitted === null);
});

test('structured rejection preserves server admission status and pending request identity', async () => {
  const api = createGameApi(async () => json({ error: 'settlement-pending', message: 'Recover the saved round.',
    admitted: true, requestId: 'pending-client-round-001' }, 503));
  await assert.rejects(api.getRound('pending-client-round-001'), error => error.status === 503
    && error.admitted === true && error.requestId === 'pending-client-round-001');
});

test('a bounded interrupted transport remains recoverable', async () => {
  const api = createGameApi((_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })), { once: true });
  }), { timeoutMs: 10 });
  await assert.rejects(api.getGame(), error => error.code === 'network-error' && error.admitted === null);
});
