// Opt-in automated fixtures only. No fixture controls are installed in the app.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { resolveSpin } from '../backend/engine.mjs';
import { MemoryStore } from '../backend/store.mjs';
import { LocalTestWallet, RoundService } from '../backend/service.mjs';
import { createApplication } from '../backend/server.mjs';
import { validateRound } from '../shared/contract.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = resolve(root, 'test-results', 'browser');
const media = JSON.parse(await readFile(join(root, 'public/media/manifest.json'), 'utf8'));
const money = cents => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
const lureCount = round => round.board.flat().filter(cell => cell.symbol === 20).length;
async function until(predicate, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error('The expected server fixture did not settle before the deadline.');
    await new Promise(resolvePoll => setTimeout(resolvePoll, 20));
  }
}
const report = { scope: 'Production build and native assets; automated API interception calls the actual round engine and settlement service with isolated test funds.',
  privateReferenceMathReproduced: false, cases: [] };

// Deterministic draw inputs exist in this test file only, never in a public route.
function testRng(seed) {
  let value = seed >>> 0;
  return maximum => { value = (Math.imul(value, 1664525) + 1013904223) >>> 0; return Math.floor(value / 4294967296 * maximum); };
}
function findDraws(before, wager, predicate, start) {
  for (let seed = start; seed < start + 100000; seed++) {
    const candidate = resolveSpin(before.feature, wager, testRng(seed));
    if (predicate(candidate, before)) return { seed, random: testRng(seed) };
  }
  throw new Error('No deterministic engine fixture matched the requested presentation.');
}
const quiet = round => !round.featureEvents.entered && !round.wheel && !round.featureEvents.capped
  && lureCount(round) === 0 && round.winCents < round.wagerCents * 4;

function harness(mode) {
  const store = new MemoryStore();
  let draw = testRng(1); let draws = 0; let firstSettlementInterrupted = false;
  const committed = new Map(); const seeds = []; const setupRounds = [];
  let initialSession; let liveStartSequence = 0;
  class TestWallet extends LocalTestWallet {
    settle(document, terms) {
      if (mode === 'recovery' && document.accounts[terms.accountId].sequence === 0 && !firstSettlementInterrupted) {
        firstSettlementInterrupted = true;
        throw new Error('Automated test interrupts settlement after durable round preparation.');
      }
      return super.settle(document, terms);
    }
  }
  const service = new RoundService({ store, wallet: new TestWallet(1000000), randomInt: maximum => { draws++; return draw(maximum); } });
  let dropped = false;
  const posts = [];
  const accountId = 'browser-fixture-account';
  async function prepare() {
    if (mode !== 'tier25') return;
    let before = await service.session(accountId);
    for (let step = 0; step < 40; step++) {
      if (before.feature?.level === 3 && before.feature.remaining === 1 && before.feature.lures === 15) {
        initialSession = before; liveStartSequence = before.sequence; return;
      }
      if (step > 0 && !before.feature) throw new Error('The actual setup feature ended before its final tier.');
      const predicate = step === 0 ? round => round.featureEvents.entered && round.winCents < 60
        : before.feature.lures < 15 ? round => lureCount(round) === 3 && !round.featureEvents.capped && round.winCents < 60
          : round => quiet(round) && round.winCents < 60;
      const selected = findDraws(before, 20, predicate, 500001 + step * 1000);
      draw = selected.random;
      const terms = { operationId: `tier25-setup-${String(step).padStart(8, '0')}`, expectedSequence: before.sequence, wagerCents: 20 };
      const round = validateRound(await service.spin(accountId, terms), terms.operationId, terms.expectedSequence);
      setupRounds.push({ sequence: round.sequence, seed: selected.seed, debitCents: round.debitCents,
        winCents: round.winCents, level: round.feature?.level, remaining: round.feature?.remaining, lures: round.feature?.lures });
      before = await service.session(accountId);
    }
    throw new Error('The bounded actual-engine setup did not reach the final tier.');
  }
  async function routeRequest(route) {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const reply = (status, data) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    try {
      if (path === '/api/session') return reply(200, { ...await service.session(accountId), csrfToken: 'automated-test-csrf' });
      if (path.startsWith('/api/operations/')) return reply(200, await service.operation(accountId, decodeURIComponent(path.split('/').at(-1))));
      assert.equal(path, '/api/rounds');
      const terms = request.postDataJSON();
      posts.push(structuredClone(terms));
      const before = await service.session(accountId);
      let existing;
      try { existing = await service.operation(accountId, terms.operationId); } catch (error) { if (error.status !== 404) throw error; }
      if (!existing) {
        const next = terms.expectedSequence;
        if (mode === 'wheel' || mode === 'super') {
          draw = maximum => mode === 'super' && maximum === 100000 ? maximum - 1
            : [90, 12].includes(maximum) ? 0 : Math.floor(maximum / 2);
          seeds.push({ sequence: next + 1, kind: mode === 'super' ? 'capped-super-with-regular-ways' : 'low-symbol-ways-and-wheel' });
        } else {
          let predicate = quiet;
          if (mode === 'feature') {
            if (next === 0) predicate = round => round.featureEvents.entered && round.winCents < round.wagerCents * 4;
            else if (next === 1) predicate = round => lureCount(round) === 1 && round.board[4].some(cell => cell.symbol === 2)
              && round.cashWinCents > 0 && round.winCents < round.wagerCents * 15;
            else if (next === 10) predicate = round => round.featureEvents.levelActivated && round.feature?.level === 1
              && !round.featureEvents.capped && round.winCents < round.wagerCents * 15;
          } else if (mode === 'tier25') {
            const live = next - liveStartSequence;
            if (live === 0) predicate = round => round.featureEvents.levelActivated && round.feature?.level === 4
              && lureCount(round) === 1 && round.winCents === 0;
            else if (live === 1) predicate = round => round.multiplier === 25 && round.waysWinCents > 0 && round.cashWinCents > 0
              && round.board[4].some(cell => cell.symbol === 2) && lureCount(round) === 0
              && !round.featureEvents.capped && round.winCents >= round.wagerCents * 30 && round.winCents < round.wagerCents * 60;
          }
          const selected = findDraws(before, terms.wagerCents, predicate, next * 1000 + 1);
          draw = selected.random; seeds.push({ sequence: next + 1, seed: selected.seed });
        }
      }
      const result = validateRound(await service.spin(accountId, terms), terms.operationId, terms.expectedSequence);
      committed.set(result.sequence, result);
      if (mode === 'recovery' && result.sequence === 2 && !dropped) {
        dropped = true;
        return route.abort('failed');
      }
      return reply(200, result);
    } catch (error) {
      return reply(error.status ?? 503, { error: error.code ?? 'retry-required', message: error.message, admitted: error.admitted ?? true });
    }
  }
  return { service, store, prepare, routeRequest, posts, committed, seeds, setupRounds,
    get initialSession() { return initialSession; }, get draws() { return draws; } };
}

async function ready(page) {
  await page.locator('#loading').waitFor({ state: 'hidden', timeout: 90000 });
  await page.locator('#scene canvas').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#spin-accessible').getAttribute('aria-label'), 'Spin');
  assert.equal(await page.locator('#panel').evaluate(element => element.open), false);
}
async function finished(page, round, timeout = 120000) {
  await page.waitForFunction(({ balance, win }) => document.getElementById('spin-accessible')?.getAttribute('aria-label') === 'Spin'
    && document.getElementById('balance-value')?.textContent === balance && document.getElementById('win-value')?.textContent === win,
  { balance: money(round.balanceCents), win: money(round.winCents) }, { timeout });
  assert.equal(await page.locator('#panel').evaluate(element => element.open), false);
}

await mkdir(output, { recursive: true });
const temporary = await mkdtemp(join(tmpdir(), 'amazing-catch-browser-'));
const application = await createApplication({ port: 0, storePath: join(temporary, 'server.json'), production: true });
const origin = await application.listen();
const browser = await chromium.launch({ headless: true,
  ...(process.env.PLAYWRIGHT_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH } : { channel: 'chrome' }),
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--autoplay-policy=no-user-gesture-required'] });

async function runCase(name, viewport, mode, exercise) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const game = harness(mode);
  const result = { name, viewport, completed: false, pageErrors: [], consoleErrors: [], assetFailures: [], cues: [], screenshots: [] };
  report.cases.push(result);
  const snapshots = [];
  const cueToStage = mode === 'feature' ? { freeSpinExcitement: 'scatter-anticipation', freespinIntro: 'feature-entry', freeSpinGemDetach: 'lure-collection',
    collectSymCollect: 'cash-collector', freespinProgressUnlock: 'unlock-fireworks', newLevelPopup: 'level-activation', freespinOutro: 'feature-summary' }
    : mode === 'wheel' ? { excitement3: 'base-big-win-anticipation', preBigWin: 'big-win', jackpotWheelLoop: 'wheel' }
      : mode === 'super' ? { preBigWin: 'big-win', jackpotWheelLoop: 'super-wheel', jackpotWinSuper: 'super-diamond-win' }
        : mode === 'tier25' ? { freespinProgressUnlock: 'unlock-fireworks', newLevelPopup: 'level-25-activation',
          excitement2: 'feature-big-win-anticipation', freespinMultiplierBeam: 'multiplier-25-beam',
          freespinTotalWinLong: 'long-outro-godray', freespinOutro: 'feature-summary' } : {};
  const captures = new Set();
  async function screenshot(stage) {
    const path = join(output, `${name}-${stage}.png`);
    await page.screenshot({ path });
    result.screenshots.push(path);
  }
  page.on('pageerror', error => result.pageErrors.push(error.stack ?? error.message));
  page.on('console', message => {
    if (message.type() !== 'error') return;
    const location = message.location().url;
    const normalLookup = location.includes('/api/operations/') && /Failed to load resource.*404/.test(message.text());
    const simulatedInterruption = mode === 'recovery' && location.includes('/api/rounds')
      && /Failed to load resource.*(?:503|ERR_FAILED)/.test(message.text());
    if (!normalLookup && !simulatedInterruption) result.consoleErrors.push(`${message.text()} (${location})`);
  });
  page.on('response', response => {
    if (response.status() >= 400 && !new URL(response.url()).pathname.startsWith('/api/')) result.assetFailures.push({ url: response.url(), status: response.status() });
    if ((mode === 'feature' || mode === 'tier25') && response.status() === 200 && new URL(response.url()).pathname === '/api/rounds') {
      void response.json().then(round => {
        // Exercise the real hurry control on quiet intervening spins, keeping
        // entry/collect/lure/activation/summary presentations at their full pace.
        if (mode === 'feature' && [3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15].includes(round.sequence)
          || mode === 'tier25' && round.sequence > game.initialSession.sequence + 2 && !round.featureEvents.completed)
          return page.keyboard.press('Space');
      }).catch(error => { if (!page.isClosed()) result.pageErrors.push(error.message); });
    }
  });
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    for (const [cue, stage] of Object.entries(cueToStage)) {
      if (media.sounds[cue]?.url !== path || captures.has(cue)) continue;
      captures.add(cue); result.cues.push(cue);
      snapshots.push((async () => {
        await page.evaluate(() => new Promise(resolveFrame => requestAnimationFrame(() => requestAnimationFrame(resolveFrame))));
        await screenshot(stage);
        if (mode === 'feature' && cue === 'freeSpinExcitement') {
          await page.locator('#quick').click(); result.normalPacedAnticipation = true;
        }
      })());
      if (mode === 'super' && cue === 'jackpotWinSuper') snapshots.push((async () => {
        await page.waitForTimeout(3600); await screenshot('credited-wheel-total');
      })());
      if (mode === 'tier25' && cue === 'freespinTotalWinLong') snapshots.push((async () => {
        await page.waitForTimeout(6100); await screenshot('long-outro-fireworks');
      })());
    }
  });
  await page.addInitScript(({ quick }) => {
    localStorage.setItem('amazing-catch:bet', '20');
    localStorage.setItem('amazing-catch:quick', String(quick));
    localStorage.setItem('amazing-catch:sound', 'true');
  }, { quick: !['feature', 'wheel', 'tier25'].includes(mode) });
  await page.route('**/api/**', game.routeRequest);
  try {
    await game.prepare();
    if (game.initialSession) result.initialFeature = { sequence: game.initialSession.sequence, ...game.initialSession.feature };
    await page.goto(origin, { waitUntil: 'domcontentloaded' });
    await ready(page); await screenshot('loaded');
    await exercise({ page, game, result, screenshot });
    await Promise.all(snapshots);
    assert.deepEqual(result.pageErrors, [], `${name}: browser exceptions`);
    assert.deepEqual(result.consoleErrors, [], `${name}: native/runtime errors`);
    assert.deepEqual(result.assetFailures, [], `${name}: missing native resources`);
    for (const cue of Object.keys(cueToStage)) assert.ok(captures.has(cue), `${name}: presentation cue ${cue} did not run`);
    result.completed = true;
  } catch (error) {
    result.error = error.stack;
    await screenshot('failure').catch(() => {});
    throw error;
  } finally {
    result.rounds = [...game.committed.values()].map(round => ({ sequence: round.sequence, debitCents: round.debitCents,
      winCents: round.winCents, multiplier: round.multiplier, featureEvents: round.featureEvents,
      collector: round.board[4].some(cell => cell.symbol === 2), lures: lureCount(round), wheel: round.wheel }));
    result.seeds = game.seeds;
    if (game.setupRounds.length) result.setupRounds = game.setupRounds;
    await context.close();
    if (result.completed && result.pageErrors.length) {
      result.completed = false;
      result.error = `Native exception during page cleanup: ${result.pageErrors.join('\n')}`;
    }
    await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ case: name, completed: result.completed, rounds: result.rounds.length,
      screenshots: result.screenshots.length, exceptions: result.pageErrors.length, error: result.error?.split('\n')[0] }));
    if (result.error && !result.completed) throw new Error(result.error);
  }
}

let failure;
try {
  await runCase('desktop-feature', { width: 1440, height: 900 }, 'feature', async ({ page, game, screenshot }) => {
    await page.keyboard.press('Space');
    await page.waitForFunction(() => /^FREE SPINS TOTAL/.test(document.getElementById('status')?.textContent ?? ''), null, { timeout: 240000 });
    const rounds = [...game.committed.values()];
    assert.equal(rounds.length, 16);
    assert.equal(rounds[0].featureEvents.entered, true);
    assert.equal(rounds[1].board[4].some(cell => cell.symbol === 2), true);
    assert.equal(lureCount(rounds[1]), 1);
    assert.equal(rounds[10].featureEvents.levelActivated, true);
    assert.equal(rounds[10].feature.level, 1);
    assert.equal(rounds[15].featureEvents.completed, true);
    assert.equal(rounds[15].feature, null);
    await finished(page, rounds[15]);
    assert.equal(await page.locator('#status').textContent(), `FREE SPINS TOTAL ${money(rounds[15].featureEvents.totalWinCents)}`);
    await screenshot('completed');
    assert.equal(game.posts.filter(post => post.expectedSequence > 0).length, 15);
  });
  await runCase('portrait-wheel', { width: 390, height: 844 }, 'wheel', async ({ page, game, result, screenshot }) => {
    const boardPoint = { x: 195, y: 447 };
    await page.mouse.click(boardPoint.x, boardPoint.y);
    await page.evaluate(() => new Promise(resolveFrame => requestAnimationFrame(() => requestAnimationFrame(resolveFrame))));
    assert.equal(game.posts.length, 0, 'an idle board tap cannot start a paid wager');
    assert.equal(await page.locator('#spin-accessible').getAttribute('aria-label'), 'Spin');
    await page.keyboard.press('Space');
    await page.waitForFunction(() => document.getElementById('spin-accessible')?.getAttribute('aria-label') === 'Hurry presentation');
    await until(() => game.committed.size > 0);
    const round = game.committed.get(1);
    assert.ok(round.wheel && round.waysWinCents + round.cashWinCents >= 15 * round.wagerCents);
    await page.waitForFunction(() => document.getElementById('hud')?.classList.contains('presentation-wheel'));
    const phase = await page.evaluate(() => ({ controls: getComputedStyle(document.querySelector('.spin-controls')).visibility,
      label: getComputedStyle(document.querySelector('.feature-label')).visibility,
      walletBottom: getComputedStyle(document.querySelector('.wallet-strip')).bottom }));
    assert.equal(phase.controls, 'hidden');
    assert.equal(phase.label, 'hidden');
    assert.equal(phase.walletBottom, '64px');
    await screenshot('wheel-controls-hidden');
    const postsBeforeHurry = game.posts.length;
    const drawsBeforeHurry = game.draws;
    const tappedAt = Date.now();
    await page.mouse.click(boardPoint.x, boardPoint.y);
    await finished(page, round);
    assert.equal(game.posts.length, postsBeforeHurry, 'a busy board tap cannot submit another wager');
    assert.equal(game.draws, drawsBeforeHurry, 'a busy board tap cannot change the frozen outcome');
    result.inputChecks = { idleBoardDidNotWager: true, busyBoardDidNotWager: true,
      hurryToSettledMs: Date.now() - tappedAt, wheelControls: phase };
    await screenshot('completed');
  });
  await runCase('desktop-super-cap', { width: 1440, height: 900 }, 'super', async ({ page, game, result, screenshot }) => {
    await page.keyboard.press('Space');
    await until(() => game.committed.size > 0);
    const round = game.committed.get(1);
    assert.equal(round.wheel.prize, 'SUPER');
    assert.equal(round.featureEvents.capped, true);
    assert.equal(round.waysWinCents, 19440);
    assert.equal(round.wheelWinCents, 80560);
    assert.equal(round.winCents, round.wagerCents * 5000);
    assert.equal(round.waysWinCents + round.cashWinCents + round.wheelWinCents, round.winCents);
    assert.notEqual(round.wheelWinCents, round.wheel.multiplier * round.wagerCents);
    result.creditedWheelCounterCents = round.wheelWinCents;
    await finished(page, round);
    assert.equal(game.posts.length, 1);
    await screenshot('completed');
  });
  await runCase('portrait-final-tier', { width: 390, height: 844 }, 'tier25', async ({ page, game, result, screenshot }) => {
    assert.equal(game.initialSession.feature.level, 3);
    assert.equal(game.initialSession.feature.remaining, 1);
    assert.equal(game.initialSession.feature.lures, 15);
    assert.equal(game.setupRounds.filter(round => round.debitCents > 0).length, 1);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => /^FREE SPINS TOTAL/.test(document.getElementById('status')?.textContent ?? ''), null, { timeout: 240000 });
    const rounds = [...game.committed.values()];
    assert.equal(rounds.length, 6);
    assert.equal(rounds[0].featureEvents.levelActivated, true);
    assert.equal(rounds[0].feature.level, 4);
    assert.equal(rounds[1].multiplier, 25);
    assert.equal(rounds[1].excitement?.level, 2);
    assert.ok(rounds[1].cashWinCents > 0 && rounds[1].waysWinCents > 0);
    assert.ok(rounds[1].winCents >= 30 * rounds[1].wagerCents);
    const last = rounds.at(-1);
    assert.equal(last.featureEvents.completed, true);
    assert.equal(last.feature, null);
    assert.ok(last.featureEvents.totalWinCents >= 30 * last.wagerCents);
    assert.ok(rounds.every(round => round.debitCents === 0));
    result.resumedFeature = true;
    result.summaryTotalCents = last.featureEvents.totalWinCents;
    await finished(page, last);
    assert.equal(await page.locator('#status').textContent(), `FREE SPINS TOTAL ${money(last.featureEvents.totalWinCents)}`);
    await screenshot('completed');
  });
  await runCase('desktop-recovery', { width: 1440, height: 900 }, 'recovery', async ({ page, game, screenshot }) => {
    await page.keyboard.press('Space');
    await page.waitForFunction(() => document.getElementById('panel-title')?.textContent === 'Recover your round');
    const pendingDraws = game.draws;
    assert.equal((await game.service.operation('browser-fixture-account', game.posts[0].operationId)).status, 'pending');
    await page.locator('#recover').click();
    await until(() => game.committed.has(1));
    await finished(page, game.committed.get(1));
    assert.equal(game.draws, pendingDraws, 'resuming pending settlement did not choose a replacement outcome');
    assert.deepEqual(game.posts[0], game.posts[1]);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => document.getElementById('panel-title')?.textContent === 'Recover your round'
      && document.getElementById('panel')?.open);
    await screenshot('lost-reply');
    const postsBeforeRecovery = game.posts.length;
    await page.locator('#recover').click();
    await finished(page, game.committed.get(2));
    assert.equal(game.posts.length, postsBeforeRecovery, 'a settled lost reply recovered by GET without another POST');
    assert.equal(Object.keys(game.store.document.walletReceipts).length, 2);
    await screenshot('completed');
  });
} catch (error) { failure = error; }
finally {
  await browser.close();
  await application.close();
  assert.ok(resolve(temporary).startsWith(resolve(tmpdir()) + (process.platform === 'win32' ? '\\' : '/')));
  await rm(temporary, { recursive: true, force: true });
  await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2));
}
if (failure) throw failure;
console.log(`Browser presentation evidence: ${join(output, 'report.json')}`);
