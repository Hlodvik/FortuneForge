# REEL RICHES — three-tier prize redistribution

**Approved and implemented locally, 2026-12-17.** The user chose to redistribute
all four values across BIG / HUGE / GIANT, approved the amounts below, and
confirmed that no existing rounds require migration. Runtime profile is now
`acpc-custom-v2`; no production deployment is authorized by this change.

## Previous distribution

The previous model used MINI 15×, MINOR 40×, MAJOR 200× and MEGA 5,000×,
with weights 60, 30, 9 and 1 in a
10,000-ticket money-symbol draw. Ordinary cash values 1/2/3/4/5/7/10× have
weights 4,500/2,400/1,400/750/450/250/150. Named prizes occupy 1% of money draws.
These are conditional money-symbol probabilities, not per-spin prize odds.

## Implemented redistribution

Average the ordered four-value list into three equal-width bands. Every old
value contributes; this is not a rename or a single-pair merge.

| Tier | Multiplier | Averaging formula | Weight / 790,000 |
| --- | ---: | --- | ---: |
| BIG | 21.25× | ¾ × 15 + ¼ × 40 | 5,424 |
| HUGE | 120× | ½ × 40 + ½ × 200 | 2,397 |
| GIANT | 3,800× | ¼ × 200 + ¾ × 5,000 | 79 |

Each ordinary cash weight is multiplied by 79. The named weights sum to
7,900 / 790,000 = 1%, and GIANT remains 1 / 10,000 money draws. The weights
solve for the old uncapped named contribution while retaining that top-tier
frequency: `(21.25×5424 + 120×2397 + 3800×79) / 790000 = 0.89×` wager per money
symbol. Including ordinary cash, the uncapped money-symbol mean remains 3.09×.

## Limits and local state

- Preserving this mean does **not** establish unchanged RTP. Conditional named
  variance changes from 246,294 to 141,158.25 in squared wager multipliers.
  Multi-Collect, the 5,000× aggregate cap and bonus lifetime affect paid return.
  An old collected MEGA exhausts the cap; a 3,800× GIANT may not end the feature.
- Keep the existing cap unless a separate change is authorized. Evaluate the
  resulting complete paid distribution before making any return claim.
- Only the three new prize IDs and exact configured values are accepted by the
  v2 contract. Quarter multipliers use integer numerator division; current
  20-minor wager steps produce exact integer amounts without rounding.
- The owner waived v1 round/feature migration for this pre-production game.
  The local host defaults to `.local/platform-v2.json`, leaving the old file
  untouched. V1 snapshots are not accepted by v2; no legacy dispatch is added.
- V2 still freezes outcomes before wallet settlement, preserves request
  idempotency and returns frozen replay replies. Future model changes must
  respect persisted rounds/features if they have become material by then.

Focused server/HTTP verification passed 20/20 tests, including every money-draw
boundary at every supported wager, the 5,000× cap, exact BIG settlement at the
minimum wager, and frozen one-debit replay. This does not certify RTP or visuals.
