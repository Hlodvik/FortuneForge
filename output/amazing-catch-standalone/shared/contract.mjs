export const GAME_ID = 'amazing-catch';
export const CONTRACT_VERSION = 1;
export const REELS = 5;
export const ROWS = 3;
export const MULTIPLIERS = Object.freeze([1, 2, 3, 5, 25]);
export const WHEEL_PRIZES = Object.freeze({ BIG: 20, MAJOR: 50, MEGA: 250, SUPER: 5000 });
export const SYMBOLS = Object.freeze({ SCATTER: 0, COLLECT: 2, CASH: 11, LURE: 20 });
export const BETS = Object.freeze([20, 40, 60, 80, 100, 200, 400, 600, 800, 1000, 2000, 3000, 5000]);
export const REGULAR_SYMBOLS = Object.freeze([3, 4, 5, 6, 7, 8, 9, 10]);
export const CASH_UNITS = Object.freeze([1, 2, 3, 4, 6, 8, 10, 12, 16, 20, 40, 100, 200]);
export const validOperationId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(value);

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const integer = (value, min = 0) => Number.isSafeInteger(value) && value >= min;
const assert = (condition, label) => { if (!condition) throw new Error(`Invalid Amazing Catch reply: ${label}.`); };

// A column-major board. Cash values are integer half-bet units (1 = 0.5x).
export function validateBoard(board) {
  assert(Array.isArray(board) && board.length === REELS, 'reel count');
  for (let column = 0; column < REELS; column++) {
    assert(Array.isArray(board[column]) && board[column].length === ROWS, 'row count');
    for (const cell of board[column]) {
      assert(object(cell) && [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 20].includes(cell.symbol), 'symbol');
      assert(integer(cell.cashUnits) && cell.cashUnits <= 200, 'cash value');
      assert(typeof cell.token === 'boolean', 'token flag');
      assert(cell.symbol === SYMBOLS.CASH ? CASH_UNITS.includes(cell.cashUnits) : cell.cashUnits === 0, 'cash symbol value');
    }
  }
  return board;
}

export function validateFeature(feature) {
  if (feature === null) return null;
  assert(object(feature) && integer(feature.level) && feature.level < MULTIPLIERS.length, 'feature level');
  assert(integer(feature.unlockedLevel) && feature.unlockedLevel >= feature.level
    && feature.unlockedLevel < MULTIPLIERS.length, 'unlocked feature level');
  assert(integer(feature.remaining, 1) && feature.remaining <= 10, 'free spin count');
  assert(integer(feature.lures) && feature.lures <= 16, 'lure progress');
  assert(BETS.includes(feature.wagerCents) && integer(feature.totalWinCents), 'feature wager and win');
  assert(typeof feature.featureId === 'string' && feature.featureId.length > 0, 'feature identity');
  return feature;
}

export function validateSession(value) {
  assert(object(value) && value.contractVersion === CONTRACT_VERSION && value.gameId === GAME_ID, 'contract');
  assert(typeof value.accountId === 'string' && value.accountId.length > 0, 'account');
  assert(integer(value.balanceCents) && integer(value.sequence), 'session balances');
  if (value.lastWinCents !== undefined) assert(integer(value.lastWinCents), 'last win');
  assert(value.currency === 'USD', 'currency');
  validateBoard(value.board);
  validateFeature(value.feature);
  assert(Array.isArray(value.bets) && value.bets.length > 0
    && value.bets.every(bet => BETS.includes(bet)), 'bets');
  if (value.paytable !== undefined) {
    assert(object(value.paytable), 'paytable');
    for (const symbol of REGULAR_SYMBOLS) for (const length of [3, 4, 5])
      assert(typeof value.paytable[symbol]?.[length] === 'number'
        && Number.isFinite(value.paytable[symbol][length]) && value.paytable[symbol][length] >= 0
        && value.paytable[symbol][length] <= 5000, 'paytable award');
  }
  return value;
}

export function validateRound(value, operationId, previousSequence) {
  validateSession(value);
  assert(value.operationId === operationId && value.sequence === previousSequence + 1, 'operation sequence');
  for (const name of ['wagerCents', 'debitCents', 'winCents', 'multiplier', 'waysWinCents', 'cashWinCents', 'wheelWinCents'])
    assert(integer(value[name], name === 'multiplier' ? 1 : 0), name);
  assert(BETS.includes(value.wagerCents) && [0, value.wagerCents].includes(value.debitCents), 'round wager');
  assert(MULTIPLIERS.includes(value.multiplier), 'multiplier');
  assert(typeof value.roundId === 'string' && value.roundId.length > 0, 'round identity');
  assert(Array.isArray(value.winningCells) && value.winningCells.every(cell => Array.isArray(cell)
    && cell.length === 2 && integer(cell[0]) && cell[0] < REELS && integer(cell[1]) && cell[1] < ROWS), 'winning cells');
  if (value.wayGroups !== undefined) {
    assert(Array.isArray(value.wayGroups) && value.wayGroups.length <= REGULAR_SYMBOLS.length, 'way groups');
    const symbols = new Set();
    let groupedCents = 0;
    for (const group of value.wayGroups) {
      assert(object(group) && REGULAR_SYMBOLS.includes(group.symbol) && !symbols.has(group.symbol), 'way group symbol');
      symbols.add(group.symbol);
      assert(integer(group.columns, 3) && group.columns <= REELS && integer(group.ways, 1) && group.ways <= 243
        && integer(group.winCents, 1), 'way group award');
      assert(Array.isArray(group.cells) && group.cells.length >= group.columns
        && group.cells.length <= ROWS * group.columns, 'way group cells');
      const occupied = new Set();
      const counts = Array(group.columns).fill(0);
      for (const cell of group.cells) {
        assert(Array.isArray(cell) && cell.length === 2 && integer(cell[0]) && cell[0] < group.columns
          && integer(cell[1]) && cell[1] < ROWS, 'way group position');
        const key = `${cell[0]}:${cell[1]}`;
        assert(!occupied.has(key) && value.board[cell[0]][cell[1]].symbol === group.symbol, 'way group match');
        occupied.add(key); counts[cell[0]]++;
      }
      assert(counts.every(count => count > 0) && counts.reduce((product, count) => product * count, 1) === group.ways,
        'way group count');
      groupedCents += group.winCents;
    }
    assert(groupedCents === value.waysWinCents, 'way group total');
  }
  if (value.excitement !== undefined && value.excitement !== null) {
    const hint = value.excitement;
    assert(object(hint) && hint.type === 'big-win' && integer(hint.level, 1) && hint.level <= 3
      && integer(hint.reel, 2) && hint.reel < REELS, 'presentation hint');
    const winning = new Set(value.winningCells.map(([column, row]) => `${column}:${row}`));
    const positions = new Set();
    assert(Array.isArray(hint.positions) && hint.positions.length > 0 && hint.positions.length <= ROWS, 'presentation positions');
    for (const position of hint.positions) {
      assert(Array.isArray(position) && position.length === 2 && position[0] === hint.reel
        && integer(position[1]) && position[1] < ROWS, 'presentation position');
      const key = `${position[0]}:${position[1]}`;
      assert(!positions.has(key) && winning.has(key), 'presentation winning position');
      positions.add(key);
    }
  }
  assert(value.wheel === null || object(value.wheel) && Object.hasOwn(WHEEL_PRIZES, value.wheel.prize)
    && value.wheel.multiplier === WHEEL_PRIZES[value.wheel.prize], 'wheel prize');
  assert(value.winCents === value.waysWinCents + value.cashWinCents + value.wheelWinCents, 'award total');
  assert(value.wheel !== null || value.wheelWinCents === 0, 'wheel award');
  const inFeature = value.debitCents === 0;
  for (let column = 0; column < REELS; column++) for (const cell of value.board[column]) {
    assert(cell.symbol !== SYMBOLS.SCATTER || !inFeature && column % 2 === 0, 'scatter position');
    assert(cell.symbol !== SYMBOLS.COLLECT || inFeature && column === REELS - 1, 'collect position');
    assert(cell.symbol !== SYMBOLS.LURE || inFeature && column % 2 === 0, 'lure position');
    assert(!cell.token || !inFeature && [7, 8, 9, 10].includes(cell.symbol), 'token position');
  }
  assert(!inFeature || value.wheel === null, 'feature wheel');
  assert(value.feature === null || value.feature.wagerCents === value.wagerCents, 'feature wager');
  assert(object(value.featureEvents) && ['entered', 'levelUnlocked', 'levelActivated', 'completed', 'capped']
    .every(key => typeof value.featureEvents[key] === 'boolean'), 'feature events');
  assert(integer(value.featureEvents.totalWinCents), 'feature total');
  return value;
}
