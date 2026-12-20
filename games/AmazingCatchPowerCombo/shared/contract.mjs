export const GAME_ID = 'AmazingCatchPowerCombo';
export const SCHEMA_VERSION = 1;
export const MATH_PROFILE_ID = 'acpc-custom-v2';
export const FEATURE_IDS = Object.freeze(['giantReels', 'multiCollect', 'cashReel']);
export const SYMBOLS = Object.freeze({ WILD: 1, COLLECT: 2, MULTI_COLLECT: 20, GIANT_REELS: 21, CASH_REEL: 22, MONEY: 30 });
export const TOKEN_FEATURES = Object.freeze({ 20: 'multiCollect', 21: 'giantReels', 22: 'cashReel' });
export const MONEY_VALUES = Object.freeze([1, 2, 3, 4, 5, 7, 10]);
export const NAMED_PRIZES = Object.freeze({ big: 21.25, huge: 120, giant: 3800 });
export const MONEY_MULTIPLIERS = Object.freeze([...MONEY_VALUES, ...Object.values(NAMED_PRIZES)]);
export const WAGER_OPTIONS = Object.freeze([20, 40, 60, 80, 100, 200, 300, 400, 500, 600, 800, 1000, 1200, 1500, 2000, 2500, 3000, 4000, 5000]);
export const MAX_WIN_MULTIPLIER = 5000;
export const validRequestId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(value);
const integer = value => Number.isSafeInteger(value) && value >= 0;
export const validAccountScope = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const check = (condition, message) => { if (!condition) throw new TypeError(message); };

export function validateBoard(board) {
  check(Array.isArray(board) && board.length === 6, 'Expected six column-major reels');
  const rows = board[0]?.length;
  check(rows === 4 || rows === 6, 'Expected four or six rows');
  for (const column of board) {
    check(Array.isArray(column) && column.length === rows, 'Reel dimensions differ');
    for (const cell of column) {
      check(cell && (cell.symbol >= 1 && cell.symbol <= 12 || [20, 21, 22, 30].includes(cell.symbol)) && Number.isInteger(cell.symbol), 'Unknown symbol');
      if (cell.symbol === 30) check(integer(cell.moneyMinor) && cell.moneyMinor > 0, 'Money symbol requires a positive value');
      else check(cell.moneyMinor === undefined && cell.prize === undefined, 'Value attached to a non-money symbol');
      check(cell.prize === undefined || Object.hasOwn(NAMED_PRIZES, cell.prize), 'Unknown prize');
    }
  }
  return board;
}

export function validateFeature(feature) {
  if (feature === null) return feature;
  check(feature && integer(feature.remaining) && feature.remaining > 0 && integer(feature.played), 'Invalid bonus progress');
  check(WAGER_OPTIONS.includes(feature.wagerMinor) && integer(feature.totalWinMinor) && integer(feature.capRemainingMinor) && feature.capRemainingMinor > 0 && feature.totalWinMinor + feature.capRemainingMinor <= feature.wagerMinor * MAX_WIN_MULTIPLIER, 'Invalid bonus value');
  check(Array.isArray(feature.active) && feature.active.length > 0 && feature.active.length <= 3 && new Set(feature.active).size === feature.active.length && feature.active.every(id => FEATURE_IDS.includes(id)), 'Invalid active features');
  return feature;
}

export function validateRound(round) {
  check(round?.schemaVersion === SCHEMA_VERSION && round.gameId === GAME_ID && round.mathProfileId === MATH_PROFILE_ID, 'Unknown round contract');
  check(validRequestId(round.requestId), 'Invalid request identifier');
  check(validAccountScope(round.accountScope), 'Invalid account recovery scope');
  check(integer(round.previousRevision) && round.revision === round.previousRevision + 1, 'Invalid revision');
  check(WAGER_OPTIONS.includes(round.wagerMinor), 'Unsupported wager');
  for (const key of ['debitedMinor', 'winMinor', 'balanceMinor', 'bonusAwarded', 'bonusAdded']) check(integer(round[key]), `Invalid ${key}`);
  validateBoard(round.board);
  check(round.rows === round.board[0].length && round.ways === round.rows ** 6, 'Invalid ways dimensions');
  validateFeature(round.featureBefore); validateFeature(round.featureAfter);
  check(round.debitedMinor === (round.featureBefore ? 0 : round.wagerMinor), 'Incorrect debit');
  check(round.rows === (round.featureBefore?.active.includes('giantReels') ? 6 : 4), 'Incorrect feature reel size');
  check(!round.featureBefore || round.featureBefore.wagerMinor === round.wagerMinor, 'Feature wager changed');
  const capAvailable = round.featureBefore?.capRemainingMinor ?? round.wagerMinor * MAX_WIN_MULTIPLIER;
  check(round.winMinor <= capAvailable && round.capReached === (round.winMinor === capAvailable), 'Invalid paid-game cap');
  check(Array.isArray(round.wins) && round.wins.length <= 10, 'Invalid way awards');
  check(new Set(round.wins.map(win => win.symbol)).size === round.wins.length, 'Duplicate symbol award');
  const validCell = value => Array.isArray(value) && value.length === 2 && value.every(Number.isInteger) && value[0] >= 0 && value[0] < 6 && value[1] >= 0 && value[1] < round.rows;
  for (const win of round.wins) {
    check(Number.isInteger(win.symbol) && win.symbol >= 3 && win.symbol <= 12 && Number.isInteger(win.count) && win.count >= 3 && win.count <= 6 && Number.isInteger(win.ways) && win.ways > 0 && integer(win.winMinor) && win.winMinor > 0 && Array.isArray(win.cells) && win.cells.every(validCell), 'Invalid way group');
    const counts = Array(win.count).fill(0), seen = new Set();
    for (const [column, row] of win.cells) {
      const key = `${column}:${row}`;
      check(column < win.count && !seen.has(key) && [win.symbol, SYMBOLS.WILD].includes(round.board[column][row].symbol), 'Invalid winning cell');
      seen.add(key); counts[column]++;
    }
    check(counts.every(Boolean) && counts.reduce((a, b) => a * b, 1) === win.ways, 'Incorrect way count');
  }
  const money = round.money;
  check(money && integer(money.totalMinor) && integer(money.awardMinor) && Array.isArray(money.cells) && Array.isArray(money.collectors), 'Invalid collect award');
  check(money.cells.every(cell => validCell(cell) && round.board[cell[0]][cell[1]].symbol === 30) && money.collectors.every(cell => validCell(cell) && round.board[cell[0]][cell[1]].symbol === 2), 'Invalid money positions');
  const expectedMoney = [], expectedCollectors = [], expectedTokens = [];
  let totalMoney = 0;
  for (let column = 0; column < 6; column++) for (let row = 0; row < round.rows; row++) {
    const cell = round.board[column][row];
    check(column !== 0 || cell.symbol !== SYMBOLS.WILD, 'Wild on first reel is outside this model');
    if (cell.symbol === SYMBOLS.MONEY) {
      const multiplier = cell.moneyMinor / round.wagerMinor;
      check(MONEY_MULTIPLIERS.includes(multiplier) && (cell.prize === undefined ? MONEY_VALUES.includes(multiplier) : NAMED_PRIZES[cell.prize] === multiplier), 'Invalid money denomination');
      expectedMoney.push([column, row]); totalMoney += cell.moneyMinor;
    }
    if (cell.symbol === SYMBOLS.COLLECT) {
      check(round.featureBefore?.active.includes('multiCollect') || column === 5, 'Collector outside permitted reels');
      expectedCollectors.push([column, row]);
    }
    if (TOKEN_FEATURES[cell.symbol]) expectedTokens.push([column, row]);
  }
  check(JSON.stringify(money.cells) === JSON.stringify(expectedMoney) && JSON.stringify(money.collectors) === JSON.stringify(expectedCollectors), 'Incomplete or duplicated money positions');
  check(round.featureBefore?.active.includes('multiCollect') || expectedCollectors.length <= 1, 'Multiple collectors outside Multi-Collect');
  check(money.totalMinor === totalMoney && money.awardMinor <= totalMoney * expectedCollectors.length, 'Invalid collect total');
  check(round.wins.reduce((sum, win) => sum + win.winMinor, 0) + money.awardMinor === round.winMinor, 'Award components differ');
  check(Array.isArray(round.tokens) && round.tokens.every(token => validCell(token.cell) && TOKEN_FEATURES[round.board[token.cell[0]][token.cell[1]].symbol] === token.feature && typeof token.activated === 'boolean' && typeof token.retriggered === 'boolean'), 'Invalid token event');
  check(JSON.stringify(round.tokens.map(token => token.cell)) === JSON.stringify(expectedTokens), 'Incomplete or duplicated token events');
  check(typeof round.capReached === 'boolean' && typeof round.bonusComplete === 'boolean', 'Invalid completion flags');
  check([0, 10].includes(round.bonusAwarded) && [0, 3].includes(round.bonusAdded), 'Invalid bonus award');
  check(round.bonusComplete === Boolean(round.featureBefore && !round.featureAfter), 'Invalid bonus completion');
  if (round.featureAfter) {
    check(round.featureAfter.wagerMinor === round.wagerMinor && round.featureAfter.capRemainingMinor === capAvailable - round.winMinor, 'Invalid retained bonus wager or cap');
    if (round.featureBefore) {
      check(round.bonusAwarded === 0 && round.featureAfter.remaining === round.featureBefore.remaining - 1 + round.bonusAdded && round.featureAfter.played === round.featureBefore.played + 1 && round.featureAfter.totalWinMinor === round.featureBefore.totalWinMinor + round.winMinor, 'Invalid bonus advancement');
      check(round.featureBefore.active.every(id => round.featureAfter.active.includes(id)) && round.featureAfter.active.length <= round.featureBefore.active.length + 1, 'Invalid feature activation');
    } else check(round.bonusAwarded === 10 && round.bonusAdded === 0 && round.featureAfter.remaining === 10 && round.featureAfter.played === 0 && round.featureAfter.totalWinMinor === 0, 'Invalid bonus entry');
  }
  if (round.presentation !== undefined) {
    check(round.presentation && Array.isArray(round.presentation.excitement) && round.presentation.excitement.length <= 5, 'Invalid anticipation metadata');
    const winningCells = new Set(round.wins.flatMap(win => win.cells).map(([column, row]) => `${column}:${row}`));
    if (money.awardMinor > 0) for (const [column, row] of money.cells) winningCells.add(`${column}:${row}`);
    let previousReel = 0;
    round.presentation.excitement.forEach((cue, index) => {
      check(cue?.type === 'BigWin' && Number.isInteger(cue.reel) && cue.reel >= 1 && cue.reel <= 5 && cue.reel > previousReel && cue.level === index + 1, 'Invalid anticipation reel or level');
      check(Array.isArray(cue.symbolPositions) && cue.symbolPositions.length > 0 && cue.symbolPositions.length <= cue.reel * round.rows, 'Invalid anticipation positions');
      const seen = new Set();
      for (const position of cue.symbolPositions) {
        check(validCell(position), 'Invalid anticipation cell');
        const [column, row] = position, key = `${column}:${row}`;
        check(column < cue.reel && !seen.has(key) && winningCells.has(key), 'Anticipation must reference unique previously landed winning cells');
        seen.add(key);
      }
      previousReel = cue.reel;
    });
  }
  return round;
}

export function validateSession(session) {
  check(session?.schemaVersion === SCHEMA_VERSION && session.gameId === GAME_ID && session.mathProfileId === MATH_PROFILE_ID, 'Unknown session contract');
  check(integer(session.revision) && integer(session.balanceMinor) && typeof session.currency === 'string', 'Invalid session');
  check(validAccountScope(session.accountScope), 'Invalid account recovery scope');
  validateBoard(session.board); validateFeature(session.feature);
  check(Array.isArray(session.wagerOptions) && session.wagerOptions.length > 0 && session.wagerOptions.every(value => WAGER_OPTIONS.includes(value)) && WAGER_OPTIONS.includes(session.wagerMinor), 'Invalid wager configuration');
  check(session.paytable && Object.keys(session.paytable).length === 10, 'Invalid paytable');
  for (let symbol = 3; symbol <= 12; symbol++) for (let count = 3; count <= 6; count++) check(Number.isFinite(session.paytable[symbol]?.[count]) && session.paytable[symbol][count] > 0, 'Invalid symbol payout');
  check(session.moneyPrizes && Array.isArray(session.moneyPrizes.values) && session.moneyPrizes.values.every(value => MONEY_MULTIPLIERS.includes(value)), 'Invalid money prize values');
  const prizeKeys = Object.keys(session.moneyPrizes).filter(key => key !== 'values');
  check(prizeKeys.length === Object.keys(NAMED_PRIZES).length && prizeKeys.every(key => Object.hasOwn(NAMED_PRIZES, key)), 'Invalid named prize identifiers');
  for (const [prize, multiplier] of Object.entries(NAMED_PRIZES)) check(session.moneyPrizes[prize] === multiplier, 'Invalid named prize');
  check(session.rtp === null, 'Unverified return must not be advertised');
  if (session.lastRound !== null) validateRound(session.lastRound);
  check(session.lastRound === null || session.lastRound.accountScope === session.accountScope && session.lastRound.revision === session.revision, 'Session recovery state differs');
  check(session.pendingRequestId === null || validRequestId(session.pendingRequestId), 'Invalid pending request');
  return session;
}
