/** Custom deterministic cosmetic policy. This function consumes no randomness,
 * changes no outcome and makes no claim about the provider's trigger policy. */
export function derivePresentation(outcome) {
  const { wagerMinor, wins, money } = outcome;
  const thresholdMinor = wagerMinor * 15;
  const cues = new Map();
  function add(reel, positions) {
    if (reel < 1 || reel > 5) return;
    const prior = positions.filter(([column]) => column < reel);
    if (!prior.length) return;
    const cells = cues.get(reel) ?? new Map();
    for (const [column, row] of prior) cells.set(`${column}:${row}`, [column, row]);
    cues.set(reel, cells);
  }
  for (const win of wins) {
    if (win.winMinor < thresholdMinor) continue;
    for (let reel = 2; reel < win.count; reel++) add(reel, win.cells);
  }
  if (money.awardMinor >= thresholdMinor) {
    for (const [reel] of money.collectors) {
      const visible = money.cells.filter(([column]) => column < reel);
      const visibleMinor = visible.reduce((total, [column, row]) => total + outcome.board[column][row].moneyMinor, 0);
      if (visibleMinor >= thresholdMinor) add(reel, visible);
    }
  }
  const excitement = [...cues].sort(([left], [right]) => left - right).map(([reel, positions], index) => ({
    type: 'BigWin', reel, level: index + 1,
    symbolPositions: [...positions.values()].sort(([columnA, rowA], [columnB, rowB]) => columnA - columnB || rowA - rowB),
  }));
  return { excitement };
}
