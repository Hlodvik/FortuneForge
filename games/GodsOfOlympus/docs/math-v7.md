# Olympus v7: eight-spin Council

This report describes the frozen v7 qualification. New patron powers and frequent small wins belong to [v8](math-v8.md), with separate replay identity.

The owner approved **40 sparks, eight Council spins, an 8× whole-Council minimum, and powers on spins 1 and 6**. Retriggers keep the existing five extra spins and thirty-spin overall limit; powers continue every five spins during extensions. Four scatters also award eight spins. Funded bonus wagers still use the actual average paid stake.

For mixed paid stakes, fractional funding is carried into the next spark cycle rather than rounded upward into an unfunded bonus. A 2.5-point average funds a 2-point Council and retains 20 point-spins of funding; another identical cycle funds 3 points and clears the remainder. Fixed-stake distributions are unchanged. The remainder is server-owned, persists across bonuses and is bounded below the forty-spin denominator. Earlier models retain their original rounding for historical replay.

The server owns all rules, RNG, persistent patron choice, progression, admission, retry safety and wallet settlement. `OlympusQualifiedMath` owns immutable, version-specific tables; `OlympusTumbleRules.Resolve` and `OlympusDivineState.Advance` are shared by the production paid path and offline qualification tool. Browser code presents server terms and outcomes. The five existing gems, chosen music and reference effects are retained.

V7 targets the reference's published **96.50% RTP**. REA captured that figure from the [official Gates of Olympus 1000 page](https://www.pragmaticplay.com/en/games/gates-of-olympus-1000/). The provider describes high volatility without publishing numerical variance; matching the reference's exact volatility remains unverified. Reference evidence and earlier measurements are documented in [the v6 report](math-v6.md).

V5 and v6 remain frozen for replay. In-progress funded meters and bonuses keep their original model and initial spin count. V7 was selected at the empty funding boundary for this historical release; new play now adopts v8 at that boundary. Signed historical result presentation also uses its recorded model's terms. V2–V4 and classic historical rounds retain their replay paths.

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
