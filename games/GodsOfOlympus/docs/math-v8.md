# Olympus v8: patron powers and frequent small wins

V8 owns the requested new powers and base profile. V5–V7 retain their deployed rules, tables and random draw order. Existing funded meters and bonuses finish on their recorded version; the next empty funding boundary selects v8. The eight-spin Council, forty sparks and funding carry remain unchanged.

## Small-win adjustment, 7 December 2026

The current v8 base game uses weights `[18,16,15,13,12,10,7,5,4]`, half of the original symbol awards, and a multiplier-unit weight of 500. Bonus tables and earlier engine models retain their existing awards and distributions. This deliberately adds returns below the wager; a paying spin is not necessarily a net gain. Awards still round to whole points, away from zero at a midpoint. Even paid wagers scale exactly; odd carried wagers can have rounding differences.

An independent 300,000-paid-cycle run for each patron (seed 20261209, wager 12 points), using the production evaluator and finishing every triggered Council, measured a base return on 34.45–34.56% of paid spins, including 14.27–14.36% below the wager. Base multipliers paid on 5.62–5.66% of spins, compared with about 0.85% in the preceding 100,000-cycle baseline. Base RTP remained approximately 51.1%, close to the preceding profile. Exact base multiplier reconciliation was checked on every measured paid outcome; deterministic tests also cover additive coins and persisted Council growth.

Full-cycle sampled RTP was 95.900% for Zeus, 104.887% for Poseidon and 106.892% for Hades. The latter two feature updates remain unbalanced prototypes; this is not a release qualification or a certified RTP. Evidence: `artifacts/olympus-reference-math/20261207-small-win-baseline.json` and `artifacts/olympus-reference-math/20261207-small-win-holdout.json`. The historical v7 qualification does not qualify these changes.

## Patron powers

Poseidon's surge now rolls 2–6 new wilds, weighted 70% / 18% / 8% / 3% / 1%. The server rolls the count and distinct eligible positions; scatters, multiplier coins and existing wilds are protected. The power schedule and eight-spin Council terms are unchanged. The selection card deliberately gives no fixed wild count.

Zeus now converts chalices and emeralds only into the three premium ordinary symbols (`8`, `A`, `J`). He neither creates nor changes wilds; wild creation belongs to Poseidon. His card uses the same simple symbol-upgrade wording.

Hades also boosts the payout multiplier of each bonus spin's initially most common ordinary symbol by 25%, including later tumbles of that same symbol during the spin. The target uses the same deterministic count/tie-break rule as his symbol conversion. Awards round once to whole points using the existing payout rule, so the effective percentage varies at small or odd funded wagers; dedicated tests cover that rounding. Base-game awards and the other patrons receive no Hades boost. His card says he spreads the most common symbol and makes it pay more.

## Replay and verification

The legacy replay fixture captures 168 base/Zeus/Poseidon/Hades outcomes and exact RNG draw domains and values from deployed release `876d21f8-00cb-4077-88cd-ed08447395d0`, source `7890e0ca2e205e3256e531ee719b63b1a4ca5bfd`. Automated tests require exact equality for v5, v6 and v7 and verify funded meters finish before adopting v8. These deterministic fixtures are automated-test-only.

The earlier 300,000-cycle prototype measurements above describe the same new mathematical parameters before assigning their own v8 identity; version separation does not retune them. Poseidon and Hades remain unbalanced prototypes and require further RTP qualification. See [the historical v7 qualification](math-v7.md).
