import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { createGameService, createGameHttpHandler } from '../server/index.mjs';

test('authenticated HTTP flow requires origin and CSRF; replay is frozen and bodies are bounded', async t => {
  const states = new Map(), ledger = new Map(); let balance = 10000;
  const store = { async read(id) { return structuredClone(states.get(id)); }, async write(id, state) { states.set(id, structuredClone(state)); }, async withLock(_id, fn) { return fn(); } };
  const wallet = { async getBalance() { return balance; }, async settle(intent) { if (ledger.has(intent.operationId)) return ledger.get(intent.operationId); balance += intent.winMinor - intent.wagerMinor; const reply = { balanceMinor: balance }; ledger.set(intent.operationId, reply); return reply; } };
  const service = createGameService({ wallet, store, rng: max => max === 60 ? 0 : max >= 124 && max <= 128 ? 122 : max - 1 });
  let handler; const server = createServer((req, res) => { handler(req, res).then(handled => { if (!handled) { res.writeHead(404); res.end(); } }); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  const origin = `http://127.0.0.1:${server.address().port}`, csrfToken = 'isolated-csrf-token-0123456789';
  handler = createGameHttpHandler({ service, allowedOrigin: origin, authenticate: async req => req.headers.cookie === 'session=isolated' ? { accountId: 'http-test', currency: 'ZAR', csrfToken } : null });
  assert.equal((await fetch(`${origin}/api/game`)).status, 401);
  const sessionResponse = await fetch(`${origin}/api/game`, { headers: { Cookie: 'session=isolated' } });
  assert.equal(sessionResponse.status, 200); const session = await sessionResponse.json(); assert.equal(session.csrfToken, csrfToken);
  const intent = { requestId: randomUUID(), wagerMinor: 100, expectedRevision: 0, accountScope: session.accountScope };
  const headers = { Cookie: 'session=isolated', Origin: origin, 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken };
  const forbidden = await fetch(`${origin}/api/rounds`, { method: 'POST', headers: { ...headers, Origin: 'https://untrusted.example' }, body: JSON.stringify(intent) });
  assert.equal(forbidden.status, 403); assert.equal((await forbidden.json()).admitted, false);
  const missingToken = await fetch(`${origin}/api/rounds`, { method: 'POST', headers: { ...headers, 'X-CSRF-Token': '' }, body: JSON.stringify(intent) }); assert.equal(missingToken.status, 403);
  const response = await fetch(`${origin}/api/rounds`, { method: 'POST', headers, body: JSON.stringify(intent) }); assert.equal(response.status, 200); const round = await response.json();
  const replay = await fetch(`${origin}/api/rounds/${intent.requestId}`, { headers }); assert.equal(replay.status, 200); assert.deepEqual(await replay.json(), round); assert.equal(ledger.size, 1);
  const oversized = await fetch(`${origin}/api/rounds`, { method: 'POST', headers, body: JSON.stringify({ ...intent, padding: 'x'.repeat(5000) }) }); assert.equal(oversized.status, 413); assert.equal((await oversized.json()).admitted, false);
  const absent = await fetch(`${origin}/api/rounds/${randomUUID()}`, { headers }); assert.equal(absent.status, 404); assert.equal((await absent.json()).error, 'not-found');
});
