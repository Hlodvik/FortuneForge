import { MATH_PROFILE_ID, MONEY_MULTIPLIERS, MONEY_VALUES, NAMED_PRIZES, WAGER_OPTIONS, MAX_WIN_MULTIPLIER } from '../shared/contract.mjs';

const freeze = value => { Object.values(value).forEach(item => { if (item && typeof item === 'object') freeze(item); }); return Object.freeze(value); };

// This is an independently selected model, not the unavailable vendor probability model.
export const PROFILE = freeze({
  id: MATH_PROFILE_ID,
  wagerOptions: [...WAGER_OPTIONS],
  capMultiplier: MAX_WIN_MULTIPLIER,
  initialBonusSpins: 10,
  extensionSpins: 3,
  // Percent of total wager per way. Published reference values; no vendor RTP claim.
  payPercent: {
    3: { 3: 50, 4: 100, 5: 150, 6: 250 },
    4: { 3: 30, 4: 50, 5: 80, 6: 200 },
    5: { 3: 30, 4: 50, 5: 80, 6: 200 },
    6: { 3: 20, 4: 40, 5: 70, 6: 150 },
    7: { 3: 20, 4: 40, 5: 70, 6: 150 },
    8: { 3: 10, 4: 20, 5: 50, 6: 100 },
    9: { 3: 10, 4: 20, 5: 50, 6: 100 },
    10: { 3: 10, 4: 20, 5: 50, 6: 100 },
    11: { 3: 10, 4: 20, 5: 50, 6: 100 },
    12: { 3: 10, 4: 20, 5: 50, 6: 100 },
  },
  // Weight order is frozen with this model ID. Wilds never occupy the first reel.
  symbolWeights: [[3, 5], [4, 7], [5, 9], [6, 10], [7, 11], [8, 12], [9, 13], [10, 14], [11, 15], [12, 16], [30, 9], [20, 1], [21, 1], [22, 1]],
  wildWeight: 2,
  collectWeight: 2,
  // 790,000 tickets: ordinary denominations retain their probabilities, named
  // prizes retain 1% combined frequency and the uncapped 3.09x money-cell mean.
  moneyWeights: MONEY_MULTIPLIERS.map((multiplier, index) => [multiplier, [355500, 189600, 110600, 59250, 35550, 19750, 11850, 5424, 2397, 79][index]]),
  baseTriggerDenominator: 60,
  featureActivationDenominator: 24,
  featureRetriggerDenominator: 50,
});

export const PAYTABLE = freeze(Object.fromEntries(Object.entries(PROFILE.payPercent).map(([symbol, pays]) => [symbol, Object.fromEntries(Object.entries(pays).map(([count, percent]) => [count, percent / 100]))])));
export const MONEY_PRIZES = freeze({ values: [...MONEY_VALUES], ...NAMED_PRIZES });
