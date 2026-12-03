# Olympus v6 math qualification

The reference is **Gates of Olympus 1000**, selected by judgment rather than a measured popularity ranking. A fresh REA `capture-browser-scenario` of the [official product page](https://www.pragmaticplay.com/en/games/gates-of-olympus-1000/) captured `RTP: 96.50%` in DOM and accessibility evidence. The [provider-authored rules](https://cdn.yesplay.bet/assets/documents/pragmatic-play-Gates-of-Olympus-1000-rules.pdf) describe high volatility. Neither source supplies numerical variance or hidden symbol weights. Exact provider math and numerical volatility parity have **not** been established.

## Authoritative implementation

`src/FortuneForge.Games.GodsOfOlympus/OlympusQualifiedMath.cs` owns v6's payout rates and immutable weighted pools. `OlympusTumbleRules.Resolve` owns the production evaluator. New cash play selects `olympus-divine-v6` through the native server's round policy, draw recording, persistence and wallet settlement. The offline tool invokes that same evaluator and `OlympusDivineState.Advance`; it contains no substitute gameplay engine or wallet.

V6 pays 1/1/1/1/1/2/3/5/10 times the wager for eight or nine tributes, in symbol order 2/3/4/5/6/7/8/A/J. Ten or eleven double those amounts; twelve or more quadruple them. Integer rates make payouts scale exactly at integer-point stakes, including odd funded bonus stakes, without the old small-stake rounding distortion. Tests couple complete seeded cycles at 2, 3, 12, 100, 101 and 2,000 points. Production admission still restricts odd stakes to funded bonus play.

The funded Council threshold changes from 40 to **100** paid spins, using their actual average funded wager. Four scatters still trigger 15 Council spins. The three powers, five-spin interval, retriggers, growing multiplier, clear-grid award and whole-Council 8× minimum remain. Patron-specific bonus weights balance the different powers; a patron stays locked throughout its Council. The help and meter read server-owned terms.

Existing v5 funded meters and bonuses finish under v5, including the 40-spark threshold, original rounding and original draws. V5 state serializes without the optional `mathVersion` field. Once the old funding cycle and bonus finish, subsequent play selects v6. V2–V4 and classic historical replay remain available. Historical rounds are not repriced.

## Independent holdout measurement

Seed **20261203**, **10,000,000 paid spins per patron**, wager **12 points**, final production v6 tables without candidate overrides. Each paid cycle includes every bonus spin and retrigger it triggers. Fifty contiguous batch means give the approximate 95% intervals below. These are sampling estimates, **not certified theoretical RTP**.

| Patron | Measured return | Approx. 95% interval | SD per paid cycle | Cycles paying at least 100× | Largest observed cycle |
|---|---:|---:|---:|---:|---:|
| Zeus | 96.16688% | 95.82300–96.51076% | 7.12827× | 0.07179% | 1,332× |
| Poseidon | 96.50451% | 96.12883–96.88019% | 7.20271× | 0.11682% | 1,167× |
| Hades | 96.64324% | 96.22780–97.05868% | 7.23922× | 0.09443% | 936× |

Every interval includes 96.50%. Base hit frequency was about 24.9%; complete-cycle hit frequency about 25.7%, with median return zero. These statistics describe this model; they do not establish the reference's numerical volatility. The guaranteed Council, 100× bonus multiplier cap and original patron feature differ from Gates. Its 1,000× multiplier tier and 15,000× win cap are not claimed here.

Raw local evidence: `artifacts/olympus-reference-math/rea-gates-product`, `reference-targets.json`, `gates-provider-rules.pdf`, and `v6-holdout.json`. REA evidence ID: `ev_ab6ca362729add54fdbf68a32a94dde000431d5da17213bc7517f3aa217b7dc9`. Calibration used seed 20261202; the holdout seed was not used to select final weights.

## Reproduce

From the repository root:

```powershell
dotnet run --project games/GodsOfOlympus/tools/FortuneForge.Games.GodsOfOlympus.Math -c Release -- --spins=10000000 --seed=20261203 --output=artifacts/olympus-reference-math/v6-holdout.json
$env:FIRESTORE_EMULATOR_HOST = '127.0.0.1:8879'
dotnet test games/GodsOfOlympus/tests/FortuneForge.Games.GodsOfOlympus.Tests -c Release
```

The emulator must already be running. Persistence tests create isolated project IDs and use a test wallet. All 30 native tests passed, including lost settlement replies, retry safety, version locking and replay tampering. The client passed 25 tests and its package build. These checks establish package behavior and native paid-path integration, not certification, a complete host browser test of v6, or a production release. Changes remain local and undeployed.
