import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createLocalHost } from '../dev/local-host.mjs';
import { GAME_ID } from '../shared/contract.mjs';
import { waitForReady } from './browser-support.mjs';
import { FISH_SYMBOLS } from '../client/src/fish-symbols.mjs';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const runId = `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomBytes(4).toString('hex')}`;
const output = path.join(packageRoot, 'test-results/browser', runId);
const dataFile = path.join(packageRoot, '.local/browser-tests', runId, 'platform.json');
const initialBalanceMinor = 1_000_000;
const report = {
  runId, startedAt: new Date().toISOString(), release: true,
  scope: 'Compiled client and compiled paid game server with isolated local infrastructure; no outcome overrides or claim of vendor private math/RTP equivalence.',
  dataFile, checks: [], screenshots: [], roundHttp: [], failedRequests: [],
  consoleErrors: [], pageErrors: [], httpFailures: [], externalRequests: [],
  settlementSnapshots: [], cleanup: {},
};
let host, browser, context, page;
const droppedRequests = new Set();
const responseTasks = new Set();
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function within(promise, description, milliseconds = 30_000) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Timed out waiting for ${description}`)), milliseconds);
    })]);
  } finally { clearTimeout(timer); }
}
const check = (name, details = {}) => { report.checks.push({ name, ...details }); console.log(`PASS ${name}`); };
const roundPath = url => new URL(url).pathname === '/api/rounds';
const requests = () => report.roundHttp.filter(item => item.method === 'POST');
const paid = ledger => ledger.complete.filter(item => item.reply.debitedMinor > 0);

async function screenshot(name) {
  const target = path.join(output, `${name}.png`);
  await page.screenshot({ path: target });
  const bytes = await readFile(target);
  report.screenshots.push({ name, path: target, bytes: bytes.length, sha256: digest(bytes) });
}

async function durable(label) {
  await host.platform.flush();
  const database = JSON.parse(await readFile(dataFile, 'utf8'));
  const account = database.accounts['local-player'];
  const state = account.rounds[GAME_ID];
  const complete = Object.values(state?.operations ?? {}).filter(operation => operation.status === 'complete');
  const wallet = Object.entries(account.operations);
  assert.equal(wallet.length, complete.length, 'Each persisted complete round must have exactly one wallet operation');
  let expectedBalance = initialBalanceMinor;
  for (const operation of complete) {
    const { reply, draft, walletOperationId } = operation;
    const settled = account.operations[walletOperationId];
    assert.ok(settled, `Wallet settlement missing for ${reply.requestId}`);
    assert.equal(settled.wagerMinor, reply.debitedMinor);
    assert.equal(settled.winMinor, reply.winMinor);
    assert.equal(settled.balanceMinor, reply.balanceMinor);
    assert.equal(draft.requestId, reply.requestId);
    assert.equal(reply.wagerMinor, 20, 'All test wagers must be the selected production 20-minor wager');
    expectedBalance += reply.winMinor - reply.debitedMinor;
  }
  assert.equal(account.balanceMinor, expectedBalance, 'Durable balance must reconcile all production settlements');
  if (state) {
    assert.equal(state.revision, complete.length);
    assert.equal(state.pendingRequestId, null);
    assert.equal(state.lastRound.balanceMinor, account.balanceMinor);
  }
  const snapshot = { label, revision: state?.revision ?? 0, balanceMinor: account.balanceMinor,
    ledgerCount: wallet.length, paidDebits: paid({ complete }).length,
    requestIds: complete.map(operation => operation.reply.requestId),
    totalDebitedMinor: wallet.reduce((sum, [, value]) => sum + value.wagerMinor, 0),
    totalWinMinor: wallet.reduce((sum, [, value]) => sum + value.winMinor, 0) };
  report.settlementSnapshots.push(snapshot);
  return { account, state, complete, snapshot };
}

const waitReady = options => waitForReady(page, options);

async function menu(kind) {
  await page.locator('[data-action="menu"]').click();
  await page.locator(`[data-menu-kind="${kind}"]`).click();
}

async function help(name) {
  await menu('help');
  await page.waitForFunction(() => [...document.querySelectorAll('.acpc-dialog img')]
    .every(image => image.complete && image.naturalWidth > 0));
  const info = await page.evaluate(async fishCount => ({
    images: [...document.querySelectorAll('.acpc-dialog img')].map(image => ({ url: image.src, width: image.naturalWidth })),
    fish: await Promise.all([...document.querySelectorAll('.acpc-pay-symbol')].slice(0, fishCount).map(async image => {
      const response = await fetch(image.src);
      if (!response.ok) throw new Error(`Fish help artwork failed: ${response.status}`);
      const bytes = await response.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      return { url: image.src, name: image.alt, bytes: bytes.byteLength,
        sha256: [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('') };
    })),
    rules: document.querySelector('.acpc-dialog-content').textContent,
    amounts: [...document.querySelectorAll('[data-pay-multiplier]')].map(cell => cell.textContent),
  }), FISH_SYMBOLS.length);
  assert.equal(info.images.length, 21, 'All original native help images and close icon must load');
  assert.ok(info.images.every(image => new URL(image.url).origin === host.origin));
  assert.match(info.rules, /46,656 Ways/);
  assert.match(info.rules, /Only 1 non-active feature/);
  assert.equal(info.amounts.length, 40);
  assert.ok(info.amounts.every(amount => /^\$\d/.test(amount)));
  for (const [index, fish] of FISH_SYMBOLS.entries()) {
    assert.equal(info.fish[index].name, fish.name);
    assert.equal(new URL(info.fish[index].url).pathname, `/art/fish/${fish.file}`);
    assert.equal(info.fish[index].sha256, fish.sha256);
    assert.equal(info.fish[index].bytes, fish.bytes);
  }
  (report.fishHelp ??= []).push({ viewport: name, fish: info.fish });
  await screenshot(name);
  await page.keyboard.press('Escape');
  check(`${name}: original help images, English rules and server paytable`, { imageCount: info.images.length });
}

try {
  await mkdir(output, { recursive: true });
  // Only release artifacts are served or executed by this local composition.
  const clientHtml = await readFile(path.join(packageRoot, 'dist/client/client/index.html'));
  const clientEntry = await readFile(path.join(packageRoot, 'dist/client/power-combo.mjs'));
  const serverBundle = await readFile(path.join(packageRoot, 'dist/server/power-combo.mjs'));
  report.releaseArtifacts = { clientHtml: digest(clientHtml), clientEntry: digest(clientEntry), serverBundle: digest(serverBundle) };
  report.clientBundles = await Promise.all((await readdir(path.join(packageRoot, 'dist/client/assets')))
    .filter(name => /\.(?:js|css)$/.test(name)).sort().map(async name => ({ name,
      sha256: digest(await readFile(path.join(packageRoot, 'dist/client/assets', name))) })));
  host = await createLocalHost({ release: true, port: 5195, dataFile, initialBalanceMinor });
  report.origin = host.origin;
  browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: 'no-preference' });
  page = await context.newPage();
  page.on('pageerror', error => report.pageErrors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') report.consoleErrors.push({ text: message.text(), location: message.location() }); });
  page.on('request', request => {
    const url = new URL(request.url());
    if (['http:', 'https:'].includes(url.protocol) && url.origin !== host.origin) report.externalRequests.push(request.url());
    if (url.pathname === '/api/rounds' || url.pathname.startsWith('/api/rounds/')) report.roundHttp.push({
      method: request.method(), url: request.url(), ...(request.postData() ? { command: request.postDataJSON() } : {}),
    });
  });
  page.on('requestfailed', request => report.failedRequests.push({ url: request.url(), method: request.method(),
    error: request.failure()?.errorText, expected: droppedRequests.has(request) }));
  page.on('response', response => {
    if (response.status() >= 400) report.httpFailures.push({ url: response.url(), status: response.status() });
    if (roundPath(response.url()) && response.request().method() === 'POST') {
      const task = response.json().then(reply => {
        const entry = report.roundHttp.findLast(item => item.method === 'POST' && item.command?.requestId === reply.requestId);
        if (entry) entry.reply = reply;
      }).catch(error => { report.pageErrors.push(`Could not inspect paid response: ${error.message}`); });
      responseTasks.add(task); task.finally(() => responseTasks.delete(task));
    }
  });

  await page.goto(host.origin, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.acpc-continue-hit:not([hidden])', { timeout: 45_000 });
  report.branding = await page.evaluate(() => {
    const logo = document.querySelector('.acpc-loading-logo');
    return { title: document.title, mountLabel: document.querySelector('.acpc-root').getAttribute('aria-label'),
      loadingLogo: { url: logo.src, alt: logo.alt, width: logo.naturalWidth, height: logo.naturalHeight } };
  });
  for (const name of [report.branding.title, report.branding.mountLabel, report.branding.loadingLogo.alt])
    assert.equal(String(name).replace(/\s/g, ''), 'REELRICHES', 'Visible/accessibility branding must use the requested name without a trademark');
  assert.ok(report.branding.loadingLogo.url.startsWith(`${host.origin}/branding/`));
  assert.ok(report.branding.loadingLogo.width > 0 && report.branding.loadingLogo.height > 0);
  assert.equal(await page.locator('[data-action="sound"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('[data-action="turbo"]').getAttribute('aria-pressed'), 'false');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('acpc.preferences.v1'))),
    { sound: true, music: true, effects: true, turbo: false });
  await screenshot('desktop-native-startup');
  await waitReady();
  assert.equal(requests().length, 0, 'Startup Continue cannot submit a paid wager');
  check('Native startup Continue, default sound enabled and normal speed');

  report.originalAudio = await page.evaluate(async () => {
    const manifestResponse = await fetch('/original/manifest.json');
    if (!manifestResponse.ok) throw new Error('Original sound manifest could not be inspected');
    const manifest = await manifestResponse.json();
    const audio = new AudioContext();
    const recordings = [];
    const result = { count: 0, recordings, contextClosed: false };
    try {
      // Decode only. No sources are connected or started, and the game's own
      // audio context/category state is never touched by this codec check.
      for (const [id, descriptor] of Object.entries(manifest.sounds)) {
        const response = await fetch(descriptor.url);
        if (!response.ok) throw new Error(`Original Opus response failed: ${id} (${response.status})`);
        const buffer = await audio.decodeAudioData(await response.arrayBuffer());
        recordings.push({ id, url: descriptor.url, durationSeconds: buffer.duration,
          sampleRate: buffer.sampleRate, channels: buffer.numberOfChannels, frames: buffer.length });
      }
      result.count = recordings.length;
      return result;
    } finally { await audio.close(); result.contextClosed = audio.state === 'closed'; }
  });
  assert.equal(report.originalAudio.count, 57);
  assert.equal(report.originalAudio.contextClosed, true);
  assert.ok(report.originalAudio.recordings.every(recording => Number.isFinite(recording.durationSeconds)
    && recording.durationSeconds > 0 && recording.frames > 0 && recording.sampleRate > 0 && recording.channels > 0));
  check('All57 original Opus recordings decode in an isolated, closed Web Audio context', { recordings: report.originalAudio.count });

  await page.locator('[data-action="bet"]').click();
  await page.locator('[data-wager-minor="20"]').click();
  assert.match(await page.locator('.acpc-value-wager .acpc-value-amount').textContent(), /0\.20/);
  await page.locator('[data-action="turbo"]').click();
  await screenshot('desktop-ready');

  const beforeBusy = await durable('before-busy-spin');
  const gate = deferred(), intercepted = deferred();
  let heldRequest;
  const hold = async route => {
    if (route.request().method() !== 'POST') return route.continue();
    heldRequest = route.request(); intercepted.resolve(); await gate.promise; await route.continue();
  };
  await page.route('**/api/rounds', hold, { times: 1 });
  const beforePosts = requests().length;
  await page.locator('[data-action="spin"]').click();
  await within(intercepted.promise, 'the first held paid request');
  for (let index = 0; index < 4; index++) await page.locator('[data-action="spin"]').click();
  await page.keyboard.press('Space');
  assert.equal(requests().length - beforePosts, 1, 'Busy taps must not create additional intent requests');
  assert.equal((await durable('busy-request-held')).snapshot.ledgerCount, beforeBusy.snapshot.ledgerCount);
  assert.equal(heldRequest.postDataJSON().wagerMinor, 20);
  await screenshot('desktop-busy-held');
  gate.resolve(); await waitReady();
  const afterBusy = await durable('after-busy-spin');
  assert.equal(paid(afterBusy).length - paid(beforeBusy).length, 1);
  assert.ok(afterBusy.complete.some(operation => operation.command.requestId === heldRequest.postDataJSON().requestId));
  check('Held first POST + repeated busy input create one paid settlement', { paidDebits: 1 });

  const beforeDrop = await durable('before-lost-confirmation');
  const settledDrop = deferred();
  let droppedRound, droppedCommand;
  await page.route('**/api/rounds', async route => {
    droppedCommand = route.request().postDataJSON();
    const response = await route.fetch();
    assert.equal(response.status(), 200);
    droppedRound = await response.json();
    droppedRequests.add(route.request());
    await route.abort('failed'); settledDrop.resolve();
  }, { times: 1 });
  await page.locator('[data-action="spin"]').click(); await within(settledDrop.promise, 'the actual dropped-confirmation settlement');
  await page.waitForSelector('.acpc-dialog[data-kind="error"][open]', { timeout: 10_000 });
  const pending = await page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith('acpc.pending.v1.')).map(([, value]) => JSON.parse(value)));
  assert.equal(pending.length, 1); assert.equal(pending[0].requestId, droppedCommand.requestId);
  const whileLost = await durable('lost-confirmation-server-already-settled');
  assert.equal(paid(whileLost).length - paid(beforeDrop).length, 1);
  assert.deepEqual(whileLost.state.operations[droppedCommand.requestId].reply, droppedRound);
  await screenshot('native-lost-confirmation');
  const beforeRecoverPosts = requests().length;
  await page.locator('[data-recover]').click(); await waitReady();
  const afterDrop = await durable('after-native-reload-recovery');
  assert.equal(paid(afterDrop).length - paid(beforeDrop).length, 1, 'Recovery must never debit the settled paid request twice');
  assert.ok(report.roundHttp.some(item => item.method === 'GET' && item.url.endsWith(`/api/rounds/${droppedCommand.requestId}`)));
  assert.ok(requests().slice(beforeRecoverPosts).every(item => afterDrop.state.operations[item.command.requestId]?.reply.debitedMinor === 0), 'Only legitimately awarded free-spin requests may follow recovery');
  assert.equal(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('acpc.pending.v1.')).length), 0);
  check('Lost confirmation: real settlement, retained intent, native RELOAD and same-ID GET recovery', { requestId: droppedCommand.requestId });

  const beforeRefresh = await durable('before-presentation-refresh');
  const settledRefresh = deferred(); let refreshRound;
  await page.route('**/api/rounds', async route => {
    const response = await route.fetch(); assert.equal(response.status(), 200);
    refreshRound = await response.json(); await route.fulfill({ response }); settledRefresh.resolve();
  }, { times: 1 });
  // Keep the real authored presentation long enough to interrupt after its confirmed reply.
  if (await page.locator('[data-action="turbo"]').getAttribute('aria-pressed') === 'true') await page.locator('[data-action="turbo"]').click();
  await page.locator('[data-action="spin"]').click(); await within(settledRefresh.promise, 'the actual pre-refresh settlement');
  await page.waitForFunction(() => document.querySelector('.acpc-root')?.dataset.phase === 'presenting');
  await page.reload({ waitUntil: 'domcontentloaded' }); await waitReady();
  const afterRefresh = await durable('after-presentation-refresh');
  assert.equal(paid(afterRefresh).length - paid(beforeRefresh).length, 1);
  assert.equal(afterRefresh.state.operations[refreshRound.requestId].reply.balanceMinor, refreshRound.balanceMinor);
  check('Reload after settlement during native presentation preserves the same settled request', { requestId: refreshRound.requestId });

  await menu('settings');
  const sound = page.locator('[data-setting="sound"]'), turbo = page.locator('[data-setting="turbo"]');
  const music = page.locator('[data-setting="music"]'), effects = page.locator('[data-setting="effects"]');
  assert.equal(await music.isChecked(), true); assert.equal(await effects.isChecked(), true);
  await sound.uncheck(); await music.uncheck(); await effects.uncheck(); await turbo.check();
  await sound.check();
  assert.equal(await music.isChecked(), false, 'Master sound must preserve the music choice');
  assert.equal(await effects.isChecked(), false, 'Master sound must preserve the effects choice');
  await effects.check(); await sound.uncheck();
  assert.equal(await page.getByRole('button', { name: 'FULL SCREEN', exact: true }).count(), 1);
  await screenshot('desktop-settings'); await page.keyboard.press('Escape');
  await page.reload({ waitUntil: 'domcontentloaded' }); await waitReady();
  assert.equal(await page.locator('[data-action="sound"]').getAttribute('aria-pressed'), 'false');
  assert.equal(await page.locator('[data-action="turbo"]').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('acpc.preferences.v1'))),
    { sound: false, music: false, effects: true, turbo: true });
  await menu('settings');
  assert.equal(await page.locator('[data-setting="music"]').isChecked(), false);
  assert.equal(await page.locator('[data-setting="effects"]').isChecked(), true);
  await page.keyboard.press('Escape');
  check('Native master/music/effects settings preserve category choices and survive reload');

  await help('desktop-help');
  await page.setViewportSize({ width: 390, height: 844 }); await sleep(350);
  await screenshot('portrait-ready'); await help('portrait-help');
  const beforeAuto = await durable('before-autoplay');
  await page.locator('[data-action="auto"]').click();
  await page.locator('select[name="count"]').selectOption('10');
  await page.locator('input[name="lossLimitMinor"]').fill('0.01');
  await page.locator('input[name="singleWinLimitMinor"]').fill('0.01');
  await screenshot('portrait-autoplay-limits');
  await page.locator('[data-start-auto]').click(); await waitReady();
  const afterAuto = await durable('after-autoplay-limits');
  assert.equal(paid(afterAuto).length - paid(beforeAuto).length, 1, 'The actual 1-minor stop limits must stop autoplay after its first paid round');
  assert.equal(await page.locator('.acpc-auto-count').isVisible(), false);
  check('Actual autoplay form count10/loss0.01/single-win0.01 stops after one paid round', { paidDebits: 1 });
  await screenshot('portrait-final');

  await Promise.all([...responseTasks]);
  const final = await durable('final');
  for (const item of requests()) {
    const operation = final.state.operations[item.command.requestId];
    assert.ok(operation?.reply, `HTTP intent ${item.command.requestId} lacks durable settlement`);
    if (item.reply) assert.deepEqual(item.reply, operation.reply, 'Visible server reply differs from durable frozen round');
  }
  assert.equal(paid(final).length, 4, 'This test intentionally submits exactly four production paid wagers');
  assert.equal(final.snapshot.totalDebitedMinor, 80);
  report.observedGameplay = {
    paidRounds: paid(final).length,
    freeRounds: final.complete.filter(operation => operation.reply.debitedMinor === 0).length,
    rows: [...new Set(final.complete.map(operation => operation.reply.rows))],
    features: [...new Set(final.complete.flatMap(operation => operation.reply.featureAfter?.active ?? []))],
    bonusStarts: final.complete.filter(operation => operation.reply.bonusAwarded > 0).length,
    scope: 'Only outcomes generated by the unchanged production randomness during this run; absent rare features are not certified by this browser check.',
  };
  assert.deepEqual(report.externalRequests, []);
  assert.deepEqual(report.httpFailures, []);
  assert.deepEqual(report.pageErrors, []);
  assert.deepEqual(report.failedRequests.filter(item => !item.expected), []);
  assert.equal(report.failedRequests.filter(item => item.expected).length, 1);
  assert.ok(report.consoleErrors.every(item => /Failed to load resource: net::ERR_FAILED/.test(item.text)), 'Unexpected browser console error');
  check('All requests use the owned origin; no unexpected runtime, media or HTTP failures');
  report.result = 'passed';
} catch (error) {
  report.result = 'failed'; report.failure = { message: error.message, stack: error.stack };
  if (page && !page.isClosed()) await screenshot('failure').catch(() => {});
  process.exitCode = 1;
} finally {
  if (context) { await context.close().catch(error => { report.cleanup.contextError = error.message; }); report.cleanup.contextClosed = true; }
  if (browser) { await browser.close().catch(error => { report.cleanup.browserError = error.message; }); report.cleanup.browserClosed = true; }
  if (host) { await host.close().catch(error => { report.cleanup.hostError = error.message; }); report.cleanup.hostClosed = true; }
  await Promise.all([...responseTasks]);
  // Teardown exceptions are part of the release check, not ignored page-close noise.
  if (report.pageErrors.length || Object.keys(report.cleanup).some(key => key.endsWith('Error'))) {
    report.result = 'failed'; process.exitCode = 1;
  }
  report.finishedAt = new Date().toISOString();
  await mkdir(output, { recursive: true });
  await writeFile(path.join(output, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ result: report.result, checks: report.checks.length, report: path.join(output, 'report.json'), dataFile,
    ...(report.failure ? { failure: report.failure.message } : {}) }, null, 2));
}
