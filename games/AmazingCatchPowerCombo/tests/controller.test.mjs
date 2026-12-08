import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createController } from '../client/src/controller.mjs';
import { createGameService, accountScope } from '../server/service.mjs';

const quietRng = max => max - 1;
const tokenRng = max => max === 60 ? 0 : max >= 124 && max <= 128 ? 122 : max - 1;
const key = accountId => `acpc.pending.v1.${accountScope(accountId)}`;
const interrupted = () => Object.assign(new Error('Connection interrupted'), { admitted: null, code: 'network-error' });
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
const tick = () => new Promise(resolve => setImmediate(resolve));
async function until(predicate) {
  for (let i = 0; i < 1000; i++) { if (predicate()) return; await tick(); }
  assert.fail('The controller did not reach the expected checkpoint');
}
function fixture(rng = quietRng) {
  const accounts = new Map(), locks = new Map(), balances = new Map(), ledger = new Map(), values = new Map();
  const calls = { play: [], getRound: [], getGame: 0, shown: [], showOptions: [], presented: [], skipped: 0 };
  let currentAccount = 'controller-test-A';
  const identity = () => ({ accountId: currentAccount, currency: 'ZAR' });
  const store = {
    async read(id) { return structuredClone(accounts.get(id)); },
    async write(id, state) { accounts.set(id, structuredClone(state)); },
    async withLock(id, fn) { const next = (locks.get(id) ?? Promise.resolve()).catch(() => {}).then(fn); locks.set(id, next); try { return await next; } finally { if (locks.get(id) === next) locks.delete(id); } },
  };
  const wallet = {
    async getBalance(id) { return balances.get(id) ?? 10000; },
    async settle(intent) {
      if (ledger.has(intent.operationId)) { assert.deepEqual(ledger.get(intent.operationId).intent, intent); return ledger.get(intent.operationId).reply; }
      const balance = await this.getBalance(intent.accountId);
      if (balance < intent.wagerMinor) throw Object.assign(new Error('Insufficient funds'), { code: 'insufficient-funds' });
      const reply = { balanceMinor: balance + intent.winMinor - intent.wagerMinor };
      balances.set(intent.accountId, reply.balanceMinor); ledger.set(intent.operationId, { intent: structuredClone(intent), reply }); return reply;
    },
  };
  const service = createGameService({ wallet, store, rng });
  const api = {
    async getGame() { calls.getGame++; return service.getGame(identity()); },
    async play(intent) { calls.play.push(structuredClone(intent)); return service.play(identity(), intent); },
    async getRound(id) { calls.getRound.push(id); return service.getRound(identity(), id); },
  };
  const storage = { getItem: name => values.get(name) ?? null, setItem: (name, value) => values.set(name, value), removeItem: name => values.delete(name) };
  const scene = { showState(session, options = {}) { calls.shown.push(structuredClone(session)); calls.showOptions.push(structuredClone(options)); }, async presentRound(round) { calls.presented.push(structuredClone(round)); }, setControls() {}, unlockAudio() {}, skipPresentation() { calls.skipped++; } };
  const create = overrides => createController({ api, storage, scene, ...overrides });
  return { api, service, wallet, storage, scene, calls, ledger, values, create, identity, switchAccount(id) { currentAccount = id; } };
}

test('initialization and a paid production round restore authoritative state', async t => {
  const f = fixture(), controller = f.create(); t.after(() => controller.destroy());
  assert.equal(await controller.initialize(), true); assert.equal(controller.state.phase, 'ready');
  assert.equal(controller.setWager(200), true); assert.equal(await controller.spin(), true);
  assert.equal(controller.state.session.revision, 1); assert.equal(controller.state.session.balanceMinor, 9800);
  assert.equal(controller.state.wagerMinor, 200); assert.equal(f.values.size, 0); assert.equal(f.calls.play.length, 1);
  assert.deepEqual(f.calls.play[0].accountScope, accountScope(f.identity().accountId));
});

test('selecting a wager updates the display port without admitting or settling a round', async t => {
  const f = fixture(), displayed = [];
  f.scene.setControls = value => displayed.push(structuredClone(value));
  const controller = f.create(); t.after(() => controller.destroy()); await controller.initialize();
  const before = controller.state.session;
  assert.equal(controller.setWager(500), true); assert.equal(displayed.at(-1).wagerMinor, 500);
  assert.equal(controller.state.session.revision, before.revision); assert.equal(controller.state.session.balanceMinor, before.balanceMinor);
  assert.equal(f.calls.play.length, 0); assert.equal(f.ledger.size, 0); assert.equal(f.values.size, 0);
});

test('ordinary result refresh preserves ambience while initialization and lost-reply recovery reset it', async t => {
  const f = fixture(), controller = f.create(); t.after(() => controller.destroy());
  await controller.initialize(); assert.ok(f.calls.showOptions.every(options => !options.preserveAudio));
  await controller.spin(); assert.equal(f.calls.showOptions.at(-1).preserveAudio, true);
  const play = f.api.play;
  f.api.play = async intent => { await play(intent); throw interrupted(); };
  await controller.spin(); f.calls.showOptions.length = 0;
  assert.equal(await controller.recover(), true);
  assert.ok(f.calls.showOptions.length > 0); assert.ok(f.calls.showOptions.every(options => !options.preserveAudio));
  assert.equal(f.calls.play.length, 2); assert.equal(f.ledger.size, 2);
});

test('a lost settled response survives refresh and restart without another paid request', async t => {
  const f = fixture(); const ordinaryPlay = f.api.play;
  f.api.play = async intent => { await ordinaryPlay(intent); throw interrupted(); };
  const first = f.create(); await first.initialize(); assert.equal(await first.spin(), false);
  const saved = JSON.parse(f.storage.getItem(key(f.identity().accountId)));
  assert.equal(first.state.recoveryPending, true); assert.equal(first.state.autoRemaining, 0); first.destroy();
  f.api.play = ordinaryPlay; const second = f.create(); t.after(() => second.destroy());
  assert.equal(await second.initialize(), true);
  assert.equal(second.state.session.revision, 1); assert.equal(f.calls.play.length, 1); assert.equal(f.ledger.size, 1);
  assert.deepEqual(f.calls.getRound, [saved.requestId]); assert.equal(f.values.size, 0);
});

test('404 recovery retries the identical persisted intent and identifier', async t => {
  const f = fixture(); const ordinaryPlay = f.api.play; let missed;
  f.api.play = async intent => { missed = structuredClone(intent); throw interrupted(); };
  const first = f.create(); await first.initialize(); await first.spin(); first.destroy();
  f.api.play = ordinaryPlay; const second = f.create({ idFactory: () => { throw new Error('Recovery must reuse the saved identifier'); } }); t.after(() => second.destroy());
  assert.equal(await second.initialize(), true); assert.deepEqual(f.calls.play, [missed]); assert.equal(f.ledger.size, 1);
  assert.equal(second.state.autoRemaining, 0);
});

test('a server-only pending operation is recovered without reconstructing or posting terms', async t => {
  const f = fixture(); const settle = f.wallet.settle.bind(f.wallet); let lost = true;
  f.wallet.settle = async intent => { const reply = await settle(intent); if (lost) { lost = false; throw interrupted(); } return reply; };
  const intent = { requestId: randomUUID(), wagerMinor: 100, expectedRevision: 0, accountScope: accountScope(f.identity().accountId) };
  await assert.rejects(f.service.play(f.identity(), intent), { error: 'settlement-pending' });
  const controller = f.create(); t.after(() => controller.destroy()); assert.equal(await controller.initialize(), true);
  assert.deepEqual(f.calls.getRound, [intent.requestId]); assert.equal(f.calls.play.length, 0); assert.equal(f.ledger.size, 1); assert.equal(controller.state.session.revision, 1);
});

test('another account never reuses or clears the first account pending intent', async t => {
  const f = fixture(); const ordinaryPlay = f.api.play;
  f.api.play = async () => { throw interrupted(); };
  const first = f.create(); await first.initialize(); await first.spin(); first.destroy();
  const original = f.storage.getItem(key('controller-test-A'));
  f.switchAccount('controller-test-B'); f.api.play = ordinaryPlay;
  const second = f.create(); t.after(() => second.destroy()); await second.initialize();
  assert.equal(f.calls.play.length, 0); assert.equal(second.state.recoveryPending, false);
  assert.equal(f.storage.getItem(key('controller-test-A')), original);
  await second.spin(); assert.equal(f.calls.play[0].accountScope, accountScope('controller-test-B'));
  assert.equal(f.storage.getItem(key('controller-test-A')), original);
});

test('stale-revision rejection clears only the rejected intent and refreshes', async t => {
  const f = fixture(), controller = f.create(); t.after(() => controller.destroy()); await controller.initialize();
  await f.service.play(f.identity(), { requestId: randomUUID(), wagerMinor: 100, expectedRevision: 0, accountScope: accountScope(f.identity().accountId) });
  assert.equal(await controller.spin(), false); assert.equal(controller.state.error.code, 'stale-revision');
  assert.equal(controller.state.session.revision, 1); assert.equal(controller.state.recoveryPending, false); assert.equal(f.values.size, 0);
  assert.equal(await controller.recover(), true); assert.equal(f.calls.play.length, 1); assert.equal(f.ledger.size, 1);
});

test('a GET authentication error never clears an earlier ambiguous wager', async t => {
  const f = fixture(); f.api.play = async () => { throw interrupted(); };
  const controller = f.create(); t.after(() => controller.destroy()); await controller.initialize(); await controller.spin();
  const saved = f.storage.getItem(key(f.identity().accountId));
  f.api.getGame = async () => { throw Object.assign(new Error('Session expired'), { admitted: false, status: 401, code: 'unauthenticated' }); };
  assert.equal(await controller.recover(), false); assert.equal(f.storage.getItem(key(f.identity().accountId)), saved); assert.equal(controller.state.recoveryPending, true);
});

test('renderer failure after settlement recovers without submitting another wager', async t => {
  const f = fixture(); f.scene.presentRound = async () => { throw new Error('Renderer unavailable'); };
  const controller = f.create(); t.after(() => controller.destroy()); await controller.initialize();
  assert.equal(await controller.spin(), false); assert.equal(controller.state.phase, 'error'); assert.equal(controller.state.autoRemaining, 0);
  assert.equal(f.values.size, 0); assert.equal(controller.state.recoveryPending, false);
  assert.equal(await controller.recover(), true); assert.equal(f.calls.play.length, 1); assert.equal(f.ledger.size, 1); assert.equal(controller.state.session.revision, 1);
});

test('a failure clearing a confirmed intent preserves replay recovery without another POST', async t => {
  const f = fixture(); const remove = f.storage.removeItem;
  f.storage.removeItem = () => { throw new Error('Storage unavailable'); };
  const controller = f.create(); t.after(() => controller.destroy()); await controller.initialize(); assert.equal(await controller.spin(), false);
  assert.equal(f.values.size, 1); assert.equal(controller.state.recoveryPending, true);
  f.storage.removeItem = remove; assert.equal(await controller.recover(), true);
  assert.equal(f.calls.play.length, 1); assert.equal(f.ledger.size, 1); assert.equal(f.values.size, 0);
});

test('storage failure blocks admission; restoration retries the same unsent intent', async t => {
  const f = fixture(); const save = f.storage.setItem; let attempted;
  f.storage.setItem = (_name, raw) => { attempted = JSON.parse(raw); throw new Error('Storage unavailable'); };
  const controller = f.create(); t.after(() => controller.destroy()); await controller.initialize();
  assert.equal(await controller.spin(), false); assert.equal(f.calls.play.length, 0); assert.equal(controller.state.error.code, 'storage-unavailable');
  assert.equal(await controller.recover(), false); assert.equal(f.calls.play.length, 0);
  f.storage.setItem = save;
  assert.equal(await controller.recover(), true); assert.deepEqual(f.calls.play, [attempted]); assert.equal(f.ledger.size, 1);
});

test('busy spin input skips presentation and cannot create another POST', async t => {
  const f = fixture(), response = deferred(); const play = f.api.play;
  f.api.play = async intent => { const round = await play(intent); await response.promise; return round; };
  const controller = f.create(); t.after(() => controller.destroy()); await controller.initialize();
  const first = controller.spin(); await until(() => f.calls.play.length === 1);
  assert.equal(await controller.spin(), false); assert.equal(f.calls.skipped, 1); assert.equal(f.calls.play.length, 1);
  const presentation = deferred(); f.scene.presentRound = async () => presentation.promise;
  response.resolve(); await until(() => controller.state.phase === 'presenting');
  await controller.spin(); assert.equal(f.calls.skipped, 2); assert.equal(f.calls.play.length, 1);
  presentation.resolve(); assert.equal(await first, true);
});

test('destroy preserves an in-flight intent for the next controller', async t => {
  const f = fixture(), response = deferred(); const play = f.api.play;
  f.api.play = async intent => { const round = await play(intent); await response.promise; return round; };
  const controller = f.create(); await controller.initialize(); const pending = controller.spin();
  await until(() => f.calls.play.length === 1); controller.destroy(); response.resolve(); await pending;
  assert.equal(controller.state.phase, 'destroyed'); assert.equal(f.values.size, 1);
  f.api.play = play; const restarted = f.create(); t.after(() => restarted.destroy()); await restarted.initialize();
  assert.equal(f.calls.play.length, 1); assert.equal(f.values.size, 0);
});

test('historical recovery never presents or rolls back a newer cross-tab revision', async t => {
  const f = fixture(), scope = accountScope(f.identity().accountId);
  const oldIntent = { requestId: randomUUID(), wagerMinor: 100, expectedRevision: 0, accountScope: scope };
  await f.service.play(f.identity(), oldIntent);
  await f.service.play(f.identity(), { ...oldIntent, requestId: randomUUID(), expectedRevision: 1 });
  f.storage.setItem(key(f.identity().accountId), JSON.stringify(oldIntent));
  const controller = f.create(); t.after(() => controller.destroy()); await controller.initialize();
  assert.equal(controller.state.session.revision, 2); assert.equal(controller.state.session.balanceMinor, 9800); assert.equal(f.calls.presented.length, 0);
  assert.ok(f.calls.shown.every(session => session.revision === 2));
});

test('modal pause before initialization and between auto rounds blocks admissions', async t => {
  const f = fixture(), controller = f.create(); t.after(() => controller.destroy()); controller.setPaused(true); await controller.initialize();
  controller.startAuto({ count: 2 }); await tick(); assert.equal(f.calls.play.length, 0);
  f.scene.presentRound = async () => { if (f.calls.play.length === 1) controller.setPaused(true); };
  controller.setPaused(false); await until(() => controller.state.phase === 'ready' && f.calls.play.length === 1);
  await tick(); assert.equal(f.calls.play.length, 1); assert.equal(controller.state.autoRemaining, 1);
  controller.setPaused(false); await until(() => controller.state.phase === 'ready' && controller.state.autoRemaining === 0);
  assert.equal(f.calls.play.length, 2);
});

test('stopping paid auto still completes all ten persisted bonus spins', async t => {
  const f = fixture(tokenRng), controller = f.create(); t.after(() => controller.destroy()); await controller.initialize();
  f.scene.presentRound = async round => { if (round.debitedMinor > 0) controller.stopAuto(); };
  controller.startAuto({ count: 3 });
  await until(() => controller.state.phase === 'ready' && controller.state.session.revision === 11);
  assert.equal(f.calls.play.length, 11); assert.equal(controller.state.session.feature, null); assert.equal(controller.state.autoRemaining, 0);
  const intents = [...f.ledger.values()].map(entry => entry.intent);
  assert.equal(intents.filter(intent => intent.wagerMinor > 0).length, 1); assert.equal(intents.reduce((total, intent) => total + intent.wagerMinor, 0), 100);
});

test('paid auto count excludes bonus rounds and automatically stops at the selected count', async t => {
  const f = fixture(tokenRng), controller = f.create(); t.after(() => controller.destroy()); await controller.initialize(); controller.startAuto({ count: 2 });
  await until(() => controller.state.phase === 'ready' && controller.state.session.revision === 22 && !controller.state.autoRemaining);
  assert.equal(f.calls.play.length, 22); assert.equal([...f.ledger.values()].filter(entry => entry.intent.wagerMinor > 0).length, 2);
});

test('automatic loss, win and single-win limits stop further paid admission', async t => {
  for (const options of [{ count: 3, lossLimitMinor: 100 }, { count: 3, winLimitMinor: 100 }, { count: 3, singleWinLimitMinor: 100 }]) {
    const f = fixture(options.lossLimitMinor ? quietRng : () => 0), controller = f.create(); t.after(() => controller.destroy());
    await controller.initialize(); controller.startAuto(options);
    await until(() => controller.state.phase === 'ready' && controller.state.session.revision === 1 && controller.state.autoRemaining === 0);
    assert.equal(f.calls.play.length, 1);
  }
});

test('connection loss stops paid auto and recovery cannot silently restart it', async t => {
  const f = fixture(), play = f.api.play;
  f.api.play = async intent => { await play(intent); throw interrupted(); };
  const controller = f.create(); t.after(() => controller.destroy()); await controller.initialize(); controller.startAuto({ count: 3 });
  await until(() => controller.state.phase === 'error'); assert.equal(controller.state.autoRemaining, 0);
  f.api.play = play; assert.equal(await controller.recover(), true); await tick();
  assert.equal(f.calls.play.length, 1); assert.equal(controller.state.session.revision, 1); assert.equal(controller.state.autoRemaining, 0);
});

test('music and effect categories are cosmetic and preserve an unresolved request', async t => {
  const f = fixture(), controls = []; let posts = 0;
  f.scene.setControls = value => controls.push(structuredClone(value));
  f.api.play = async () => { posts++; throw interrupted(); };
  const controller = f.create(); t.after(() => controller.destroy()); await controller.initialize();
  assert.equal(controller.state.music, true); assert.equal(controller.state.effects, true);
  await controller.spin(); const saved = f.storage.getItem(key(f.identity().accountId));
  const { revision, balanceMinor } = controller.state.session;
  assert.equal(controller.setMusic(false), true); assert.equal(controller.setEffects(false), true);
  assert.equal(controls.at(-1).music, false); assert.equal(controls.at(-1).effects, false);
  assert.equal(controller.state.session.revision, revision); assert.equal(controller.state.session.balanceMinor, balanceMinor);
  assert.equal(f.storage.getItem(key(f.identity().accountId)), saved); assert.equal(controller.state.recoveryPending, true); assert.equal(posts, 1);
  controller.destroy(); assert.equal(controller.setMusic(true), false); assert.equal(controller.setEffects(true), false);
});
