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

const root = fileURLToPath(new URL('..', import.meta.url));
const runId = `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomBytes(4).toString('hex')}`;
const output = path.join(root, 'test-results/presentation', runId);
const dataFile = path.join(root, '.local/presentation-tests', runId, 'platform.json');
const report = { runId, startedAt: new Date().toISOString(),
  scope: 'Compiled public client entry and paid compiled server with actual unmodified randomness; read-only native scene observations and still images, no video.',
  dataFile, checks: [], screenshots: [], motion: [], layouts: [],
  pageErrors: [], consoleErrors: [], httpFailures: [], failedRequests: [], externalRequests: [], cleanup: {} };
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
let host, browser, context, page;
const fishResponses = new Map(), fishResponseTasks = new Set();
const check = (name, detail = {}) => { report.checks.push({ name, ...detail }); console.log(`PASS ${name}`); };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function still(name) {
  const target = path.join(output, `${name}.png`);
  const observation = await page.evaluate(() => {
    const diagnostics = window.presentationGame?.diagnostics;
    return { now: performance.now(), spinning: diagnostics?.spinning,
      mode: diagnostics?.reelMotion?.mode, reelElapsed: diagnostics?.reelMotion?.elapsed };
  }).catch(() => null);
  await page.screenshot({ path: target });
  const bytes = await readFile(target);
  report.screenshots.push({ name, path: target, sha256: hash(bytes), bytes: bytes.length, observation });
}

async function snapshot() {
  return page.evaluate(() => JSON.parse(JSON.stringify(window.presentationGame.diagnostics)));
}

function overlap(a, b) {
  return Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
    * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
}

function dimmerReview(dimmer, viewport) {
  assert.equal(dimmer.visible, true);
  assert.ok(dimmer.alpha >= .5);
  assert.equal(dimmer.cardsAlpha, 1);
  assert.equal(dimmer.behindCards, true);
  assert.ok(dimmer.bounds.x <= .5 && dimmer.bounds.y <= .5
    && dimmer.bounds.x + dimmer.bounds.width >= viewport.width - .5
    && dimmer.bounds.y + dimmer.bounds.height >= viewport.height - .5,
  'The opening dimmer must cover the full viewport behind the cards');
  logoReview(dimmer.logoBounds, viewport, 'startup');
}

function logoReview(bounds, viewport, label) {
  assert.ok(bounds?.width > 0 && bounds.height > 0, `${label}: actual logo bounds must be observable`);
  assert.ok(bounds.x >= -.5 && bounds.y >= -.5 && bounds.x + bounds.width <= viewport.width + .5
    && bounds.y + bounds.height <= viewport.height + .5, `${label}: the complete wordmark must fit inside the viewport`);
}

async function layoutReview(diag, viewport, label) {
  const bounds = diag.geometry;
  assert.ok(bounds?.cabinet && bounds.controls, 'Native cabinet and actual control visual bounds must be observable');
  logoReview(bounds.logo, viewport, label);
  const comparisons = [];
  for (const [id, rect] of Object.entries(bounds.controls)) {
    if (!rect.width || !rect.height) continue;
    const area = overlap(bounds.cabinet, rect);
    comparisons.push({ id, rect, cabinetIntersectionArea: area });
    assert.ok(area <= .5, `${label}: native ${id} art overlaps the cabinet by ${area.toFixed(2)}px²`);
    assert.ok(rect.x >= -1 && rect.y >= -1 && rect.x + rect.width <= viewport.width + 1
      && rect.y + rect.height <= viewport.height + 1, `${label}: ${id} art is outside the viewport`);
  }
  assert.ok(comparisons.some(item => item.id === 'spin'), 'The native Spin button must be measured');
  if (label.includes('active-tracer')) assert.ok(bounds.controls.spinTracer?.width > 0,
    'The visible spinning tracer halo must be measured while active');
  const hitAreas = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.acpc-hit')]
    .map(button => [button.dataset.action, button.getBoundingClientRect().toJSON()])));
  for (const [id, hit] of Object.entries(hitAreas)) {
    const art = bounds.controls[id];
    assert.ok(art?.width > 0, `Native ${id} artwork must be visible`);
    const centerDifference = Math.hypot(hit.x + hit.width / 2 - art.x - art.width / 2,
      hit.y + hit.height / 2 - art.y - art.height / 2);
    assert.ok(centerDifference < Math.max(8, hit.width * .15), `${label}: ${id} transparent hit area misses its native art`);
  }
  report.layouts.push({ label, viewport, cabinet: bounds.cabinet, logo: bounds.logo, comparisons, hitAreas });
}

function motionReview(samples, mode) {
  const moving = samples.filter(sample => sample.diagnostics.spinning);
  assert.ok(moving.length >= 3, `${mode}: insufficient actual animation samples`);
  const expectedSpeed = mode === 'normal' ? 10 : 20;
  let independentWraps = 0;
  for (const sample of moving) {
    const motion = sample.diagnostics.reelMotion;
    assert.ok(motion && motion.columns.length === 6, 'Six actual reel strips must be observable');
    assert.equal(motion.symbolsPerSecond, expectedSpeed);
  }
  const columns = [];
  for (let column = 0; column < 6; column++) {
    const trace = moving.map(sample => sample.diagnostics.reelMotion.columns[column]).filter(item => item.moving);
    assert.ok(trace.length >= 2, `${mode}: reel${column} did not move`);
    for (let index = 1; index < trace.length; index++) {
      assert.ok(trace[index].distance >= trace[index - 1].distance, 'Travel must progress continuously');
      assert.ok(trace[index].recycled >= trace[index - 1].recycled, 'Recycled-slot count must not reverse');
      const before = trace[index - 1].positions, after = trace[index].positions;
      assert.equal(after.length, before.length);
      const beforeById = new Map(before.map(slot => [slot.id, slot]));
      const resets = after.filter(slot => slot.y < beforeById.get(slot.id).y - 160).length;
      if (resets > 0 && resets < after.length) independentWraps++;
    }
    for (const item of trace) {
      assert.ok(Math.abs(item.containerY) < .01, 'The reel container must remain fixed while individual slots rotate');
      assert.ok(item.offset >= 0 && item.offset < 160, 'The strip offset must remain inside one symbol pitch');
      const centers = item.positions.map(slot => slot.y).sort((a, b) => a - b);
      assert.ok(centers.slice(1).every((value, index) => Math.abs(value - centers[index] - 160) < .01),
        'Moving symbol slots must remain evenly spaced through recycling');
      assert.ok(centers[0] - 80 <= -moving[0].diagnostics.rows * 80
        && centers.at(-1) + 80 >= moving[0].diagnostics.rows * 80,
      'Guard rows must continuously cover the visible reel aperture');
    }
    const last = trace.at(-1);
    assert.ok(last.recycled >= 1, `${mode}: reel${column} never recycled a symbol slot`);
    columns.push({ column, samples: trace.length, distance: last.distance, recycled: last.recycled });
  }
  assert.ok(independentWraps > 0, `${mode}: all rows reset together rather than cycling individual symbols`);
  return { samples: moving.length, expectedSymbolsPerSecond: expectedSpeed, independentWraps, columns };
}

async function spin(mode, viewportName) {
  const desired = mode === 'fast';
  if ((await page.locator('[data-action="turbo"]').getAttribute('aria-pressed') === 'true') !== desired)
    await page.locator('[data-action="turbo"]').click();
  const start = await page.evaluate(() => {
    const capture = { samples: [], eventsStart: window.presentationEvents.length, done: false, seenMoving: false };
    window.motionCapture = capture;
    function frame() {
      if (capture.done) return;
      const diagnostics = JSON.parse(JSON.stringify(window.presentationGame.diagnostics));
      if (diagnostics.spinning) { capture.seenMoving = true; capture.samples.push({ now: performance.now(), diagnostics }); }
      else if (capture.seenMoving) { capture.done = true; capture.finishedAt = performance.now(); return; }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    return { revision: window.presentationGame.state.session.revision, now: performance.now() };
  });
  await page.locator('[data-action="spin"]').click();
  await still(`${viewportName}-${mode}-motion-a`);
  await sleep(mode === 'normal' ? 140 : 30);
  await still(`${viewportName}-${mode}-motion-b`);
  await page.waitForFunction(() => window.motionCapture.done, null, { timeout: 45_000 });
  await page.waitForFunction(() => window.presentationEvents.slice(window.motionCapture.eventsStart)
    .some(event => event.name === 'reel-motion-complete'), null, { timeout: 45_000 });
  const captured = await page.evaluate(() => ({
    capture: window.motionCapture,
    events: window.presentationEvents.slice(window.motionCapture.eventsStart),
    state: window.presentationGame.state,
    diagnostics: window.presentationGame.diagnostics,
  }));
  const observations = motionReview(captured.capture.samples, mode);
  const starts = captured.events.filter(item => item.name === 'spinStart');
  const completes = captured.events.filter(item => item.name === 'spinComplete');
  const stops = captured.events.filter(item => item.name === 'reelBounce');
  assert.equal(starts.length, 1);
  assert.equal(stops.length, 6);
  assert.ok(completes.length >= 1);
  const motionMs = completes[0].now - starts[0].now;
  const settledMotionMs = captured.events.find(item => item.name === 'reel-motion-complete').now - starts[0].now;
  const reelStopMs = stops.map(item => item.now - starts[0].now);
  const round = captured.state.session.lastRound;
  assert.equal(round.previousRevision, start.revision);
  assert.equal(round.debitedMinor, 20);
  assert.deepEqual(captured.diagnostics.renderedBoard, round.board,
    'The native stopped reels must show the authoritative paid board');
  const anticipationCount = round.presentation?.excitement?.length ?? 0;
  const expected = mode === 'normal' ? { minimumMs: 800, stopGapMs: 80, tailMs: 180 }
    : { minimumMs: 180, stopGapMs: 15, tailMs: 90 };
  // Win counters and token/bonus animations follow spinComplete and are excluded.
  // Authoritative anticipation annotations can legitimately extend the spin.
  if (!anticipationCount) {
    assert.ok(reelStopMs[0] >= expected.minimumMs - 65, `${mode}: first reel stopped before the intended minimum`);
    assert.ok(settledMotionMs < (mode === 'normal' ? 2300 : 1100), `${mode}: actual reels exceeded the cadence bound`);
  }
  const viewport = page.viewportSize();
  await layoutReview(captured.capture.samples[Math.floor(captured.capture.samples.length / 2)].diagnostics,
    viewport, `${viewportName}-${mode}-active-tracer`);
  report.motion.push({ viewport: viewportName, mode, motionMs, settledMotionMs, reelStopMs, expected, anticipationCount,
    observations, samples: captured.capture.samples, requestId: round.requestId, board: round.board });
  await waitForReady(page);
  check(`${viewportName} ${mode}: individual continuous strips and actual stop cadence`, { motionMs, settledMotionMs, anticipationCount });
}

try {
  await mkdir(output, { recursive: true });
  const entry = await readFile(path.join(root, 'dist/client/power-combo.mjs'));
  const server = await readFile(path.join(root, 'dist/server/power-combo.mjs'));
  report.release = { client: hash(entry), server: hash(server) };
  const css = (await readdir(path.join(root, 'dist/client/assets'))).filter(name => name.endsWith('.css'));
  assert.ok(css.length);
  host = await createLocalHost({ port: 5196, release: true, dataFile, initialBalanceMinor: 1_000_000 });
  browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  page = await context.newPage();
  page.on('pageerror', error => report.pageErrors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') report.consoleErrors.push(message.text()); });
  page.on('request', request => {
    const url = new URL(request.url());
    if (['http:', 'https:'].includes(url.protocol) && url.origin !== host.origin) report.externalRequests.push(request.url());
  });
  page.on('requestfailed', request => report.failedRequests.push({ url: request.url(), error: request.failure()?.errorText }));
  page.on('response', response => {
    if (response.status() >= 400) report.httpFailures.push({ url: response.url(), status: response.status() });
    const fish = FISH_SYMBOLS.find(item => new URL(response.url()).pathname === `/art/fish/${item.file}`);
    if (fish) {
      const task = response.body().then(bytes => {
        fishResponses.set(fish.id, { id: fish.id, name: fish.name, url: response.url(),
          bytes: bytes.length, sha256: hash(bytes) });
      }).catch(error => report.pageErrors.push(`Fish image response could not be verified: ${error.message}`));
      fishResponseTasks.add(task); task.finally(() => fishResponseTasks.delete(task));
    }
  });
  // A neutral embedding page supplies the public entry's mount and transport.
  // All game modules, assets and paid API responses still come from release.
  // Declaring this fixture's empty favicon avoids Chrome's unrelated automatic
  // /favicon.ico lookup before the game package is mounted.
  await page.route('**/healthz', route => route.fulfill({ status: 200, contentType: 'text/html',
    body: '<!doctype html><html><head><link rel="icon" href="data:,"></head><body><main id="game"></main></body></html>' }));
  await page.goto(`${host.origin}/healthz`);
  await page.evaluate(async styles => {
    document.documentElement.innerHTML = `<head><link rel="icon" href="data:,">${styles.map(url => `<link rel="stylesheet" href="${url}">`).join('')}</head><body><main id="game"></main></body>`;
    const response = await fetch('/local/session');
    const { csrfToken } = await response.json();
    const transport = (url, options = {}) => fetch(url, { ...options, credentials: 'same-origin',
      headers: { ...options.headers, 'X-CSRF-Token': csrfToken } });
    const { mountPowerCombo, default: defaultMount } = await import('/power-combo.mjs');
    if (typeof mountPowerCombo !== 'function' || defaultMount !== mountPowerCombo)
      throw new Error('The compiled public named and default mount exports must both be preserved');
    window.presentationEvents = [];
    window.presentationGame = await mountPowerCombo({ element: document.getElementById('game'), transport,
      onPresentation(name, detail) { window.presentationEvents.push({ name, detail, now: performance.now(),
        mode: window.presentationGame?.state.turbo ? 'fast' : 'normal' }); } });
    addEventListener('pagehide', () => window.presentationGame.destroy(), { once: true });
  }, css.map(name => `/assets/${name}`));
  const startup = await snapshot();
  dimmerReview(startup.openingDimmer, page.viewportSize());
  report.startupDimmer = { before: startup.openingDimmer };
  await still('desktop-startup-dim-background-bright-cards');
  await page.setViewportSize({ width: 390, height: 844 }); await sleep(150);
  const portraitStartup = await snapshot();
  dimmerReview(portraitStartup.openingDimmer, page.viewportSize());
  report.startupDimmer.portrait = portraitStartup.openingDimmer;
  await still('portrait-startup-dim-background-bright-cards');
  await page.setViewportSize({ width: 1280, height: 720 }); await sleep(150);
  await waitForReady(page);
  const after = await snapshot();
  assert.equal(after.openingDimmer.visible, false);
  report.startupDimmer.after = after.openingDimmer;
  check('Startup dimmer sits behind bright native cards and is removed after Continue');
  await page.locator('[data-action="sound"]').click();
  await page.locator('[data-action="bet"]').click();
  await page.locator('[data-wager-minor="20"]').click();
  await layoutReview(await snapshot(), page.viewportSize(), 'desktop-idle');
  await still('desktop-controls-outside-cabinet');
  await spin('normal', 'desktop');
  await spin('fast', 'desktop');
  await page.setViewportSize({ width: 1440, height: 900 }); await sleep(200);
  await layoutReview(await snapshot(), page.viewportSize(), 'desktop-1440-idle');
  await still('desktop-1440-controls-outside-cabinet');
  await page.setViewportSize({ width: 390, height: 844 }); await sleep(200);
  await layoutReview(await snapshot(), page.viewportSize(), 'portrait-idle');
  await still('portrait-controls-outside-cabinet');
  await spin('normal', 'portrait');
  await spin('fast', 'portrait');
  check('Native cabinet and control/tracer art do not overlap in desktop and portrait');

  const flightEvents = await page.evaluate(() => window.presentationEvents.filter(event =>
    event.name === 'gem-flight' || event.name === 'gem-flight-complete'));
  const starts = flightEvents.filter(event => event.name === 'gem-flight');
  const ends = new Map(flightEvents.filter(event => event.name === 'gem-flight-complete')
    .map(event => [event.detail.flightId, event]));
  report.gemFlights = starts.map(event => {
    const end = ends.get(event.detail.flightId);
    assert.ok(end, 'Every naturally observed gem flight must complete');
    assert.ok(event.detail.duration >= 1000 && event.detail.duration <= 1300);
    assert.ok(end.detail.elapsedMs >= event.detail.duration * .85
      && end.detail.elapsedMs <= event.detail.duration + 400,
    'Gem-to-pile flights must retain the slower pacing in both reel modes');
    return { flightId: event.detail.flightId, mode: event.mode, feature: event.detail.feature,
      requestedMs: event.detail.duration, elapsedMs: end.detail.elapsedMs };
  });
  report.gemFlightCoverage = { naturallyObserved: starts.length,
    modes: [...new Set(report.gemFlights.map(flight => flight.mode))],
    scope: 'Only naturally occurring flights in this paid run; deterministic native fixtures cover unobserved colours/modes.' };
  if (starts.length) check('Naturally observed gem flights retain slow pacing without turbo compression',
    report.gemFlightCoverage);

  await Promise.all([...fishResponseTasks]);
  report.fishInputs = FISH_SYMBOLS.map(fish => {
    const observed = fishResponses.get(fish.id);
    assert.ok(observed, `The compiled public scene must load ${fish.name} artwork`);
    assert.equal(observed.sha256, fish.sha256);
    assert.equal(observed.bytes, fish.bytes);
    return observed;
  });
  check('Compiled public scene loads all five canonical replacement fish files with exact hashes');

  await host.platform.flush();
  const database = JSON.parse(await readFile(dataFile));
  const account = database.accounts['local-player'];
  const state = account.rounds[GAME_ID];
  const complete = Object.values(state.operations).filter(operation => operation.status === 'complete');
  assert.equal(Object.keys(account.operations).length, complete.length);
  assert.equal(state.revision, complete.length);
  assert.equal(state.pendingRequestId, null);
  let expectedBalance = 1_000_000;
  for (const operation of complete) {
    const actual = account.operations[operation.walletOperationId];
    assert.equal(actual.wagerMinor, operation.reply.debitedMinor);
    assert.equal(actual.winMinor, operation.reply.winMinor);
    expectedBalance += actual.winMinor - actual.wagerMinor;
  }
  assert.equal(account.balanceMinor, expectedBalance);
  assert.equal(complete.filter(operation => operation.reply.debitedMinor > 0).length, 4);
  for (const motion of report.motion) assert.deepEqual(state.operations[motion.requestId].reply.board, motion.board,
    'Cosmetic reel motion must leave the frozen authoritative board unchanged');
  report.ledger = { revision: state.revision, balanceMinor: account.balanceMinor, operations: complete.length,
    paid: complete.filter(operation => operation.reply.debitedMinor > 0).length,
    free: complete.filter(operation => operation.reply.debitedMinor === 0).length };
  assert.deepEqual(report.pageErrors, []);
  assert.deepEqual(report.consoleErrors, []);
  assert.deepEqual(report.httpFailures, []);
  assert.deepEqual(report.failedRequests, []);
  assert.deepEqual(report.externalRequests, []);
  check('All paid boards and wallet settlements remain authoritative and unchanged');
  report.result = 'passed';
} catch (error) {
  report.result = 'failed'; report.failure = { message: error.message, stack: error.stack };
  if (page && !page.isClosed()) await still('failure').catch(() => {});
  process.exitCode = 1;
} finally {
  if (page && !page.isClosed()) await page.evaluate(() => {
    if (window.motionCapture) window.motionCapture.done = true;
    window.presentationGame?.destroy();
  }).catch(error => { report.cleanup.destroyError = error.message; });
  if (context) { await context.close().catch(error => { report.cleanup.contextError = error.message; }); report.cleanup.contextClosed = true; }
  if (browser) { await browser.close().catch(error => { report.cleanup.browserError = error.message; }); report.cleanup.browserClosed = true; }
  if (host) { await host.close().catch(error => { report.cleanup.hostError = error.message; }); report.cleanup.hostClosed = true; }
  await Promise.all([...fishResponseTasks]);
  if (report.pageErrors.length || Object.keys(report.cleanup).some(key => key.endsWith('Error'))) { report.result = 'failed'; process.exitCode = 1; }
  report.finishedAt = new Date().toISOString();
  await mkdir(output, { recursive: true });
  await writeFile(path.join(output, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ result: report.result, checks: report.checks.length, report: path.join(output, 'report.json'),
    ...(report.failure ? { failure: report.failure.message } : {}) }, null, 2));
}
