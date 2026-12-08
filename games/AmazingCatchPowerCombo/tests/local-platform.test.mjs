import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createLocalPlatform } from '../dev/local-platform.mjs';

async function isolated(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'acpc-platform-'));
  t.after(() => {
    const resolved = path.resolve(directory);
    if (path.dirname(resolved) !== path.resolve(os.tmpdir()) || !path.basename(resolved).startsWith('acpc-platform-'))
      throw new Error('Refusing to remove a path outside the isolated test directory.');
    return rm(resolved, { recursive: true, force: true });
  });
  return { filePath: path.join(directory, 'platform.json'), namespace: 'test-game',
    initialAccounts: { a: { balanceMinor: 1000, currency: 'USD' }, b: { balanceMinor: 1000, currency: 'USD' } } };
}

test('wallet settles the same operation once across process-style restarts', async t => {
  const options = await isolated(t), first = await createLocalPlatform(options);
  const settlement = { accountId: 'a', operationId: 'round-1', wagerMinor: 20, winMinor: 50, currency: 'USD' };
  assert.deepEqual(await first.wallet.settle(settlement), { balanceMinor: 1030 });
  await first.store.write('a', { revision: 1, pending: 'test' });
  const restarted = await createLocalPlatform(options);
  assert.deepEqual(await restarted.wallet.settle(settlement), { balanceMinor: 1030 });
  assert.equal(await restarted.wallet.getBalance('a'), 1030);
  assert.deepEqual(await restarted.store.read('a'), { revision: 1, pending: 'test' });
  await assert.rejects(restarted.wallet.settle({ ...settlement, winMinor: 51 }), { code: 'wallet-operation-conflict' });
});

test('concurrent accounts and duplicate settlements retain every ledger operation', async t => {
  const platform = await createLocalPlatform(await isolated(t));
  await Promise.all(Array.from({ length: 40 }, (_, index) => platform.wallet.settle({
    accountId: index % 2 ? 'a' : 'b', operationId: `operation-${index}`, wagerMinor: 20, winMinor: 0, currency: 'USD',
  })));
  assert.equal(await platform.wallet.getBalance('a'), 600);
  assert.equal(await platform.wallet.getBalance('b'), 600);
  const request = { accountId: 'a', operationId: 'duplicate', wagerMinor: 20, winMinor: 0, currency: 'USD' };
  await Promise.all(Array.from({ length: 15 }, () => platform.wallet.settle(request)));
  assert.equal(await platform.wallet.getBalance('a'), 580);
});

test('insufficient funds and invalid settlement preserve durable funds and ledger', async t => {
  const options = await isolated(t), platform = await createLocalPlatform(options);
  const before = await readFile(options.filePath, 'utf8');
  await assert.rejects(platform.wallet.settle({ accountId: 'a', operationId: 'denied', wagerMinor: 1001, winMinor: 2000, currency: 'USD' }), { code: 'insufficient-funds' });
  await assert.rejects(platform.wallet.settle({ accountId: 'a', operationId: 'denied', wagerMinor: 20, winMinor: 5, currency: 'EUR' }), { code: 'currency-mismatch' });
  assert.equal(await readFile(options.filePath, 'utf8'), before);
  assert.equal(await platform.wallet.getBalance('a'), 1000);
});

test('stored rounds are snapshots and per-account admission is serialized', async t => {
  const platform = await createLocalPlatform(await isolated(t));
  await platform.store.write('a', { revision: 0 });
  await Promise.all(Array.from({ length: 25 }, () => platform.store.withLock('a', async () => {
    const state = await platform.store.read('a');
    await new Promise(resolve => setImmediate(resolve));
    await platform.store.write('a', { revision: state.revision + 1 });
  })));
  const snapshot = await platform.store.read('a');
  assert.equal(snapshot.revision, 25); snapshot.revision = 400;
  assert.equal((await platform.store.read('a')).revision, 25);
});
