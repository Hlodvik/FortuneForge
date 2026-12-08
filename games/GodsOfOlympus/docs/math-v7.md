# Olympus v7: eight-spin Council

## Unreleased small-win adjustment, 7 December 2026

The current v7 base game uses weights `[18,16,15,13,12,10,7,5,4]`, half of the original symbol awards, and a multiplier-unit weight of 500. Bonus tables and earlier engine models retain their existing awards and distributions. This deliberately adds returns below the wager; a paying spin is not necessarily a net gain. Awards still round to whole points, away from zero at a midpoint. Even paid wagers scale exactly; odd carried wagers can have rounding differences.

An independent 300,000-paid-cycle run for each patron (seed 20261209, wager 12 points), using the production evaluator and finishing every triggered Council, measured a base return on 34.45–34.56% of paid spins, including 14.27–14.36% below the wager. Base multipliers paid on 5.62–5.66% of spins, compared with about 0.85% in the preceding 100,000-cycle baseline. Base RTP remained approximately 51.1%, close to the preceding profile. Exact base multiplier reconciliation was checked on every measured paid outcome; deterministic tests also cover additive coins and persisted Council growth.

Full-cycle sampled RTP was 95.900% for Zeus, 104.887% for Poseidon and 106.892% for Hades. The latter two feature updates remain unbalanced prototypes; this is not a release qualification or a certified RTP. Evidence: `artifacts/olympus-reference-math/20261207-small-win-baseline.json` and `artifacts/olympus-reference-math/20261207-small-win-holdout.json`. Earlier release figures below describe the historical qualification, not this prototype.

## Unreleased patron feature updates

Poseidon's surge now rolls 2–6 new wilds, weighted 70% / 18% / 8% / 3% / 1%. The server rolls the count and distinct eligible positions; scatters, multiplier coins and existing wilds are protected. The power schedule and eight-spin Council terms are unchanged. The selection card deliberately gives no fixed wild count.

Zeus now converts chalices and emeralds only into the three premium ordinary symbols (`8`, `A`, `J`). He neither creates nor changes wilds; wild creation belongs to Poseidon. His card uses the same simple symbol-upgrade wording.

Hades also boosts the payout multiplier of each bonus spin's initially most common ordinary symbol by 25%, including later tumbles of that same symbol during the spin. The target uses the same deterministic count/tie-break rule as his symbol conversion. Awards round once to whole points using the existing payout rule, so the effective percentage varies at small or odd funded wagers; dedicated tests cover that rounding. Base-game awards and the other patrons receive no Hades boost. His card says he spreads the most common symbol and makes it pay more.

A quick Hades check of 100,000 complete paid cycles at 12 points, seed 20261207, returned **105.231%** with an approximate 95% interval of **103.085%–107.377%**. Raw evidence: `artifacts/olympus-reference-math/hades-common-symbol-boost-check.json`. This prototype boost needs balancing before release; the earlier Hades qualification is not a qualification of the changed feature.

The qualification table below predates these changes and describes the earlier patron powers. A quick development check of 100,000 complete paid cycles, seed 20261207, returned **100.534%** for Poseidon, with an approximate 95% interval of **97.972%–103.096%**. This indicates more generous payouts; the changed features have not been balanced or qualified to the earlier 96.50% target. Raw evidence: `artifacts/olympus-reference-math/poseidon-variable-wilds-check.json`. The base game, paytable and multiplier weights were not retuned for these feature updates.

The owner approved **40 sparks, eight Council spins, an 8× whole-Council minimum, and powers on spins 1 and 6**. Retriggers keep the existing five extra spins and thirty-spin overall limit; powers continue every five spins during extensions. Four scatters also award eight spins. Funded bonus wagers still use the actual average paid stake.

For mixed paid stakes, fractional funding is carried into the next spark cycle rather than rounded upward into an unfunded bonus. A 2.5-point average funds a 2-point Council and retains 20 point-spins of funding; another identical cycle funds 3 points and clears the remainder. Fixed-stake distributions are unchanged. The remainder is server-owned, persists across bonuses and is bounded below the forty-spin denominator. Earlier models retain their original rounding for historical replay.

The server owns all rules, RNG, persistent patron choice, progression, admission, retry safety and wallet settlement. `OlympusQualifiedMath` owns immutable, version-specific tables; `OlympusTumbleRules.Resolve` and `OlympusDivineState.Advance` are shared by the production paid path and offline qualification tool. Browser code presents server terms and outcomes. The five existing gems, chosen music and reference effects are retained.

V7 targets the reference's published **96.50% RTP**. REA captured that figure from the [official Gates of Olympus 1000 page](https://www.pragmaticplay.com/en/games/gates-of-olympus-1000/). The provider describes high volatility without publishing numerical variance; matching the reference's exact volatility remains unverified. Reference evidence and earlier measurements are documented in [the v6 report](math-v6.md).

V5 and v6 remain frozen for replay. In-progress funded meters and bonuses keep their original model and initial spin count. At the next empty funding boundary, new play selects v7. Signed historical result presentation also uses its recorded model's terms. V2–V4 and classic historical rounds retain their replay paths.

## Verification

Release qualification used the final production tables, seed **20261205**, wager **12 points**, and **10,000,000 paid cycles per patron**, completing every triggered bonus. Calibration used other seeds. Results are finite samples, not certified theoretical returns.

| Patron | Return | Approximate 95% half-width | SD per paid cycle |
|---|---:|---:|---:|
| Zeus | 96.525% | 0.146 percentage points | 3.892× |
| Poseidon | 96.561% | 0.213 percentage points | 4.894× |
| Hades | 96.658% | 0.247 percentage points | 4.554× |

All intervals contain the 96.50% target. The smaller Council intentionally changes the measured win distribution; no exact numerical volatility match with the provider is claimed.

The offline tool runs the production evaluator and progression, finishes all bonus spins before advancing each paid cycle, and uses deterministic inputs only in isolated automated analysis. It never creates a public demo or changes production randomness. Its 50 contiguous batch means yield approximate sampling intervals, not certified theoretical RTP. Raw release qualification is `artifacts/olympus-reference-math/v7-release-qualification.json`.

```powershell
dotnet run --project games/GodsOfOlympus/tools/FortuneForge.Games.GodsOfOlympus.Math -c Release -- --spins=10000000 --seed=20261205 --output=artifacts/olympus-reference-math/v7-release-qualification.json
$env:FIRESTORE_EMULATOR_HOST = '127.0.0.1:8879'
dotnet test games/GodsOfOlympus/tests/FortuneForge.Games.GodsOfOlympus.Tests -c Release
```

The emulator must already be running; native persistence tests create isolated project IDs and use a test wallet. Thirty-nine native tests cover eight-spin awards, funded wagers, powers, the minimum payout, exact stake scaling, frozen v5/v6 replay, interruption recovery and settlement idempotency. Twenty-six client tests cover the package API, controller and presentation, including v7 terms and legacy recovery. Seven focused host client tests cover routing/maintenance and transport. Import checks and builds establish packaging scope rather than financial correctness. Production deployment and smoke checks are recorded separately by the guarded release workflow.
