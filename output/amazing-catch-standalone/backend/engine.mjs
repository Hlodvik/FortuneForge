import { randomInt, randomUUID } from 'node:crypto';
import { BETS, CASH_UNITS, MULTIPLIERS, REGULAR_SYMBOLS, SYMBOLS, WHEEL_PRIZES, validateBoard } from '../shared/contract.mjs';

// Chosen independent math. These weights are not the reference game's hidden math.
export const MODEL_VERSION = 'independent-weighted-v1';
export const PAYTABLE = Object.freeze({
  3: Object.freeze({ 3: 3, 4: 12.5, 5: 30 }),
  4: Object.freeze({ 3: 2, 4: 7.5, 5: 20 }),
  5: Object.freeze({ 3: 1, 4: 4, 5: 15 }),
  6: Object.freeze({ 3: 0.5, 4: 2, 5: 10 }),
  7: Object.freeze({ 3: 0.3, 4: 1, 5: 5 }),
  8: Object.freeze({ 3: 0.2, 4: 0.8, 5: 4 }),
  9: Object.freeze({ 3: 0.2, 4: 0.6, 5: 4 }),
  10: Object.freeze({ 3: 0.2, 4: 0.4, 5: 4 }),
});
const frozenEntries = entries => Object.freeze(entries.map(entry => Object.freeze(entry)));
const REGULAR_WEIGHTS = frozenEntries([[3, 6], [4, 8], [5, 10], [6, 12], [7, 18], [8, 18], [9, 18], [10, 18]]);
const chosenCashWeights = [400, 220, 120, 80, 50, 40, 30, 20, 15, 10, 8, 5, 2];
const CASH_WEIGHTS = frozenEntries(CASH_UNITS.map((unit, index) => [unit, chosenCashWeights[index]]));
const WHEEL_WEIGHTS = frozenEntries([['BIG', 90000], ['MAJOR', 9000], ['MEGA', 990], ['SUPER', 10]]);
const EXCITEMENT_TIERS = frozenEntries([[60, 3], [30, 2], [15, 1]]);
export const MODEL_PARAMETERS = Object.freeze({ regularWeights: REGULAR_WEIGHTS, cashWeights: CASH_WEIGHTS,
  baseCashWeight: 10, baseScatterWeight: 7, featureCashWeight: 15, featureLureWeight: 5,
  featureCollectorWeight: 10, tokenOneIn: 90, wheelOnTokenOneIn: 12, wheelWeights: WHEEL_WEIGHTS,
  capMultiplier: 5000, initialFeatureSpins: 10, nextLevelSpins: 5, luresPerLevel: 4 });

function choose(entries, rng) {
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  let draw = rng(total);
  if (!Number.isSafeInteger(draw) || draw < 0 || draw >= total) throw new Error('Invalid random draw.');
  for (const [value, weight] of entries) { if (draw < weight) return value; draw -= weight; }
  throw new Error('Invalid weighted distribution.');
}

export function initialBoard() {
  return Array.from({ length: 5 }, (_, column) => Array.from({ length: 3 }, (_, row) =>
    ({ symbol: REGULAR_SYMBOLS[(column + row) % REGULAR_SYMBOLS.length], cashUnits: 0, token: false })));
}

function generateBoard(inFeature, rng) {
  return Array.from({ length: 5 }, (_, column) => {
    let specialUsed = false;
    return Array.from({ length: 3 }, () => {
      const weights = [...REGULAR_WEIGHTS, [SYMBOLS.CASH, inFeature ? MODEL_PARAMETERS.featureCashWeight : MODEL_PARAMETERS.baseCashWeight]];
      if (!specialUsed && column % 2 === 0) weights.push([inFeature ? SYMBOLS.LURE : SYMBOLS.SCATTER,
        inFeature ? MODEL_PARAMETERS.featureLureWeight : MODEL_PARAMETERS.baseScatterWeight]);
      if (inFeature && column === 4 && !specialUsed) weights.push([SYMBOLS.COLLECT, MODEL_PARAMETERS.featureCollectorWeight]);
      const symbol = choose(weights, rng);
      if ([SYMBOLS.LURE, SYMBOLS.SCATTER, SYMBOLS.COLLECT].includes(symbol)) specialUsed = true;
      return { symbol, cashUnits: symbol === SYMBOLS.CASH ? choose(CASH_WEIGHTS, rng) : 0, token: false };
    });
  });
}

/** Calculates awards from server-generated positions; the HTTP API never accepts a board. */
export function evaluateBoard(board, wagerCents, multiplier = 1, inFeature = false) {
  validateBoard(board);
  if (!BETS.includes(wagerCents) || !MULTIPLIERS.includes(multiplier)) throw new Error('Invalid engine terms.');
  const cells = new Map();
  const mark = (column, row) => cells.set(`${column}:${row}`, [column, row]);
  const wayGroups = [];
  let waysWinCents = 0;
  for (const symbol of REGULAR_SYMBOLS) {
    const matches = [];
    for (let column = 0; column < 5; column++) {
      const rows = board[column].flatMap((cell, row) => cell.symbol === symbol ? [row] : []);
      if (!rows.length) break;
      matches.push(rows);
    }
    if (matches.length < 3) continue;
    const ways = matches.reduce((product, rows) => product * rows.length, 1);
    // Integer tenths avoid floating point money accumulation.
    const groupWinCents = wagerCents * Math.round(PAYTABLE[symbol][matches.length] * 10) * ways * multiplier / 10;
    waysWinCents += groupWinCents;
    wayGroups.push({ symbol, columns: matches.length, ways, winCents: groupWinCents,
      cells: matches.flatMap((rows, column) => rows.map(row => [column, row])) });
    matches.forEach((rows, column) => rows.forEach(row => mark(column, row)));
  }
  let cashWinCents = 0;
  if (inFeature && board[4].some(cell => cell.symbol === SYMBOLS.COLLECT)) {
    board.forEach((column, x) => column.forEach((cell, y) => {
      if (cell.symbol === SYMBOLS.CASH) { cashWinCents += wagerCents * cell.cashUnits * multiplier / 2; mark(x, y); }
      if (cell.symbol === SYMBOLS.COLLECT) mark(x, y);
    }));
  } else {
    const columns = [];
    for (const column of board) {
      const matches = column.flatMap((cell, row) => cell.symbol === SYMBOLS.CASH ? [row] : []);
      if (!matches.length) break;
      columns.push(matches);
    }
    if (columns.length >= 3) columns.forEach((rows, column) => rows.forEach(row => {
      cashWinCents += wagerCents * board[column][row].cashUnits * multiplier / 2;
      mark(column, row);
    }));
  }
  if (!Number.isSafeInteger(waysWinCents) || !Number.isSafeInteger(cashWinCents)) throw new Error('Invalid monetary result.');
  return { waysWinCents, cashWinCents, winningCells: [...cells.values()], wayGroups };
}

/** Four lifetime lures unlock each next tier; unlocked tiers activate after the current tier ends. */
export function advanceFeature(before, lureCount, winCents, capped) {
  if (!Number.isSafeInteger(lureCount) || lureCount < 0) throw new Error('Invalid lure count.');
  const lastLevel = MULTIPLIERS.length - 1;
  const next = { ...before, remaining: before.remaining - 1,
    lures: Math.min(lastLevel * MODEL_PARAMETERS.luresPerLevel, before.lures + lureCount),
    totalWinCents: before.totalWinCents + winCents };
  next.unlockedLevel = Math.max(before.unlockedLevel, Math.min(lastLevel, Math.floor(next.lures / MODEL_PARAMETERS.luresPerLevel)));
  const levelUnlocked = next.unlockedLevel > before.unlockedLevel;
  let levelActivated = false;
  if (!capped && next.remaining === 0 && next.level < next.unlockedLevel) {
    next.level += 1; next.remaining = MODEL_PARAMETERS.nextLevelSpins; levelActivated = true;
  }
  const completed = capped || next.remaining === 0;
  return { feature: completed ? null : next, levelUnlocked, levelActivated, completed, totalWinCents: next.totalWinCents };
}

/** Chosen presentation policy only; it makes no random draw or monetary decision. */
export function presentationExcitement({ wayGroups, winningCells, waysWinCents, cashWinCents, wagerCents }) {
  if (!wayGroups.length) return undefined;
  const tier = EXCITEMENT_TIERS.find(([threshold]) => waysWinCents + cashWinCents >= wagerCents * threshold);
  if (!tier) return undefined;
  const reel = Math.max(...wayGroups.map(group => group.columns)) - 1;
  return { type: 'big-win', reel, level: tier[1], positions: winningCells.filter(([column]) => column === reel) };
}

/** Authoritative draw and progression, with injectable randomness for isolated unit tests only. */
export function resolveSpin(feature, wagerCents, rng = randomInt) {
  if (!BETS.includes(wagerCents)) throw new Error('Invalid wager.');
  if (feature && feature.wagerCents !== wagerCents) throw new Error('The feature wager is locked.');
  const inFeature = feature !== null;
  const multiplier = inFeature ? MULTIPLIERS[feature.level] : 1;
  const board = generateBoard(inFeature, rng);
  const trigger = !inFeature && [0, 2, 4].every(column => board[column].some(cell => cell.symbol === SYMBOLS.SCATTER));
  let wheel = null;
  if (!inFeature && !trigger && rng(MODEL_PARAMETERS.tokenOneIn) === 0) {
    const eligible = board.flatMap((column, x) => column.flatMap((cell, y) =>
      cell.symbol >= 7 && cell.symbol <= 10 ? [[x, y]] : []));
    if (eligible.length) {
      const [column, row] = eligible[rng(eligible.length)];
      board[column][row].token = true;
      if (rng(MODEL_PARAMETERS.wheelOnTokenOneIn) === 0) { const prize = choose(WHEEL_WEIGHTS, rng); wheel = { prize, multiplier: WHEEL_PRIZES[prize] }; }
    }
  }
  const evaluated = evaluateBoard(board, wagerCents, multiplier, inFeature);
  const capCents = wagerCents * MODEL_PARAMETERS.capMultiplier;
  const remainingCap = capCents - (feature?.totalWinCents ?? 0);
  if (!Number.isSafeInteger(remainingCap) || remainingCap <= 0) throw new Error('Invalid persisted feature cap.');
  const rawWin = evaluated.waysWinCents + evaluated.cashWinCents + (wheel ? wagerCents * wheel.multiplier : 0);
  const winCents = Math.min(remainingCap, rawWin);
  const capped = rawWin >= remainingCap;
  const waysWinCents = Math.min(winCents, evaluated.waysWinCents);
  const cashWinCents = Math.min(winCents - waysWinCents, evaluated.cashWinCents);
  let unallocatedWaysWin = waysWinCents;
  const wayGroups = evaluated.wayGroups.flatMap(group => {
    const allocated = Math.min(group.winCents, unallocatedWaysWin);
    unallocatedWaysWin -= allocated;
    return allocated > 0 ? [{ ...group, winCents: allocated }] : [];
  });
  const excitement = presentationExcitement({ wayGroups, winningCells: evaluated.winningCells,
    waysWinCents, cashWinCents, wagerCents });
  let nextFeature = null;
  const featureEvents = { entered: false, levelUnlocked: false, levelActivated: false, completed: false,
    capped, totalWinCents: winCents };
  if (inFeature) {
    const lures = board.flat().filter(cell => cell.symbol === SYMBOLS.LURE).length;
    const advanced = advanceFeature(feature, lures, winCents, capped);
    nextFeature = advanced.feature;
    Object.assign(featureEvents, { levelUnlocked: advanced.levelUnlocked, levelActivated: advanced.levelActivated,
      completed: advanced.completed, totalWinCents: advanced.totalWinCents });
  } else if (trigger && !capped) {
    nextFeature = { featureId: randomUUID(), level: 0, unlockedLevel: 0, remaining: MODEL_PARAMETERS.initialFeatureSpins, lures: 0,
      wagerCents, totalWinCents: winCents };
    featureEvents.entered = true;
  }
  return { board, feature: nextFeature, wagerCents, debitCents: inFeature ? 0 : wagerCents, winCents,
    multiplier, waysWinCents, cashWinCents, wheelWinCents: winCents - waysWinCents - cashWinCents,
    winningCells: evaluated.winningCells, wayGroups, ...(excitement ? { excitement } : {}),
    wheel, featureEvents, modelVersion: MODEL_VERSION };
}
