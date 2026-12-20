import { randomInt } from 'node:crypto';
import { SYMBOLS, TOKEN_FEATURES, NAMED_PRIZES, MAX_WIN_MULTIPLIER, validateBoard } from '../shared/contract.mjs';
import { PROFILE } from './profile.mjs';
import { derivePresentation } from './presentation.mjs';

const prizeNames = Object.fromEntries(Object.entries(NAMED_PRIZES).map(([name, multiplier]) => [multiplier, name]));
const clone = value => structuredClone(value);
function draw(rng, max) {
  const result = rng(max);
  if (!Number.isInteger(result) || result < 0 || result >= max) throw new TypeError('Random source returned an invalid integer');
  return result;
}
function choose(entries, rng) {
  let ticket = draw(rng, entries.reduce((sum, [, weight]) => sum + weight, 0));
  for (const [value, weight] of entries) { if (ticket < weight) return value; ticket -= weight; }
  throw new Error('Invalid model weights');
}
function moneyCell(wagerMinor, rng) {
  const multiplier = choose(PROFILE.moneyWeights, rng);
  // All denominations are exact quarter multipliers. Supported 20-minor wager
  // steps divide this integer numerator without rounding away player funds.
  const numerator = wagerMinor * (multiplier * 4);
  if (!Number.isSafeInteger(numerator) || numerator % 4 !== 0) throw new TypeError('Money denomination does not settle to integer minor units');
  return { symbol: SYMBOLS.MONEY, moneyMinor: numerator / 4, ...(prizeNames[multiplier] ? { prize: prizeNames[multiplier] } : {}) };
}

export function initialBoard() {
  return Array.from({ length: 6 }, (_, column) => Array.from({ length: 4 }, (_, row) => ({ symbol: 3 + (column * 3 + row) % 10 })));
}

export function generateBoard({ wagerMinor, feature }, rng = randomInt) {
  const rows = feature?.active.includes('giantReels') ? 6 : 4;
  const multiCollect = feature?.active.includes('multiCollect');
  const cashReel = feature?.active.includes('cashReel') ? draw(rng, 4) + 1 : null;
  let collectorPlaced = false;
  return Array.from({ length: 6 }, (_, column) => Array.from({ length: rows }, () => {
    if (column === cashReel) return moneyCell(wagerMinor, rng);
    const weights = [...PROFILE.symbolWeights];
    if (column > 0 && column < 5) weights.push([SYMBOLS.WILD, PROFILE.wildWeight]);
    if (multiCollect || column === 5 && !collectorPlaced) weights.push([SYMBOLS.COLLECT, PROFILE.collectWeight]);
    const symbol = choose(weights, rng);
    if (symbol === SYMBOLS.COLLECT) collectorPlaced = true;
    return symbol === SYMBOLS.MONEY ? moneyCell(wagerMinor, rng) : { symbol };
  }));
}

/** Authoritative regular ways evaluator. This model has no wilds on reel one,
 * so every physical winning way has one unambiguous natural symbol owner. */
export function evaluateBoard(board, wagerMinor) {
  validateBoard(board);
  if (board[0].some(cell => cell.symbol === SYMBOLS.WILD)) throw new TypeError('This model excludes wilds from reel one');
  const wins = [];
  for (let symbol = 3; symbol <= 12; symbol++) {
    const columns = [];
    for (const column of board) {
      const matches = column.flatMap((cell, row) => [symbol, SYMBOLS.WILD].includes(cell.symbol) ? [row] : []);
      if (!matches.length) break;
      columns.push(matches);
    }
    if (columns.length < 3) continue;
    const ways = columns.reduce((count, rows) => count * rows.length, 1);
    const winMinor = Math.floor(wagerMinor * PROFILE.payPercent[symbol][columns.length] * ways / 100);
    if (winMinor) wins.push({ symbol, count: columns.length, ways, winMinor, cells: columns.flatMap((rows, column) => rows.map(row => [column, row])) });
  }
  const money = { cells: [], collectors: [], totalMinor: 0, awardMinor: 0 };
  for (let column = 0; column < 6; column++) for (let row = 0; row < board[column].length; row++) {
    const cell = board[column][row];
    if (cell.symbol === SYMBOLS.MONEY) { money.cells.push([column, row]); money.totalMinor += cell.moneyMinor; }
    if (cell.symbol === SYMBOLS.COLLECT) money.collectors.push([column, row]);
  }
  money.awardMinor = money.totalMinor * money.collectors.length;
  return { wins, money };
}

/** Pure settlement seam used by the production engine and isolated unit tests. */
export function resolveBoard({ board, wagerMinor, feature = null }, rng = randomInt) {
  const before = clone(feature);
  const { wins, money } = evaluateBoard(board, wagerMinor);
  const capAvailable = feature?.capRemainingMinor ?? wagerMinor * MAX_WIN_MULTIPLIER;
  let budget = capAvailable;
  const creditedWins = wins.flatMap(win => {
    const amount = Math.min(budget, win.winMinor); budget -= amount;
    return amount ? [{ ...win, winMinor: amount }] : [];
  });
  money.awardMinor = Math.min(budget, money.awardMinor); budget -= money.awardMinor;
  const winMinor = capAvailable - budget;
  const capReached = budget === 0;
  const tokens = board.flatMap((column, col) => column.flatMap((cell, row) => TOKEN_FEATURES[cell.symbol] ? [{ feature: TOKEN_FEATURES[cell.symbol], cell: [col, row], activated: false, retriggered: false }] : []));
  const present = [...new Set(tokens.map(token => token.feature))];
  let after = null, bonusAwarded = 0, bonusAdded = 0, activated = [], retriggered = [];
  if (!capReached && !feature && present.length && draw(rng, PROFILE.baseTriggerDenominator) === 0) {
    activated = present; bonusAwarded = PROFILE.initialBonusSpins;
    after = { active: [...present], remaining: bonusAwarded, played: 0, wagerMinor, totalWinMinor: 0, capRemainingMinor: budget };
  } else if (feature) {
    after = { ...clone(feature), played: feature.played + 1, remaining: feature.remaining - 1, totalWinMinor: feature.totalWinMinor + winMinor, capRemainingMinor: budget };
    if (!capReached) {
      const inactive = present.filter(id => !feature.active.includes(id));
      if (inactive.length && draw(rng, PROFILE.featureActivationDenominator) === 0) {
        activated = [inactive[draw(rng, inactive.length)]]; after.active.push(...activated); bonusAdded = PROFILE.extensionSpins;
      } else {
        const active = present.filter(id => feature.active.includes(id));
        if (active.length && draw(rng, PROFILE.featureRetriggerDenominator) === 0) { retriggered = [active[draw(rng, active.length)]]; bonusAdded = PROFILE.extensionSpins; }
      }
      after.remaining += bonusAdded;
    }
    if (after.remaining <= 0 || capReached) after = null;
  }
  for (const token of tokens) { token.activated = activated.includes(token.feature); token.retriggered = retriggered.includes(token.feature); }
  const outcome = {
    board: clone(board), rows: board[0].length, ways: board[0].length ** 6,
    wagerMinor, debitedMinor: feature ? 0 : wagerMinor, winMinor,
    wins: creditedWins, money, tokens, featureBefore: before, featureAfter: after,
    bonusAwarded, bonusAdded, bonusComplete: Boolean(feature && !after),
    bonusTotalMinor: feature ? feature.totalWinMinor + winMinor : 0, capReached,
  };
  return { ...outcome, presentation: derivePresentation(outcome) };
}

export function resolveSpin(input, rng = randomInt) {
  return resolveBoard({ ...input, board: generateBoard(input, rng) }, rng);
}
