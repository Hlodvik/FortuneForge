# Nightwire production math analysis

This tool references the production domain directly. It does not call a live
wallet or service, alter payouts, or supply interactive game outcomes. Run it
from the repository checkout. Every output path must be new; existing evidence
is never overwritten.

Generate a reproducible native-v2 complete-cycle corpus:

```powershell
dotnet run --project tools/FortuneForge.CipherProtocolMath -c Release -- --generate --cycles 1000000 --seed 1 --out output/cipher-protocol/math-v3/corpus-1.json
```

Each seed creates the domain's PCG32 source and a fresh native-v2 state. The
production engine resolves the cash spin and every earned bonus spin. Buckets
contain a normalized award in tenths of the wager, whether a bonus occurred,
observed occurrence count, and aligned `seeds` / `bonusSpinCounts` arrays.
Retention is bounded separately for bonus and nonbonus outcomes: the first
32,768 zero-return variants, 1,024 variants for returns of 1–100 tenths, and
64 variants above 100 tenths. Counts include all generated cycles, including
variants beyond retention. `--seed` sets the first seed of another search;
use nonoverlapping ranges when combining corpora. `buckets` is a top-level
report property. Progress is printed every 50,000 cycles.

Exhaustively qualify every shipped book entry at all six allowed wagers:

```powershell
dotnet run --project tools/FortuneForge.CipherProtocolMath -c Release -- --qualify-book --out output/cipher-protocol/math-v3/book-qualification.json --reference games/CipherProtocol/math/reference/agent-rage-base-v18-payout-mass.csv
```

Only this automated qualification controls the initial uniform-index draw to
select each entry. All boards, effects, progression and credited ways then come
from the current production engine. The tool checks each completed cycle
against its declared book award, every intermediate contract and cap, and
receipt replay for every bonus spin plus sampled base spins. `--wagers` can
select a subset for an initial check; a subset does not establish all-wager
qualification. No controlled selection is added to a gameplay interface.
The default production math identifier must be the book model before this
command can qualify it; a successful legacy-native run is not book evidence.

Measure production cycles with three independent fixed seeds at R1, R5 and R50:

```powershell
dotnet run --project tools/FortuneForge.CipherProtocolMath -c Release -- --audit --cycles 250000 --seed 20261208 --out output/cipher-protocol/math-v3/measurement.json
```

Use `--wager` for one wager or `--wagers` for a comma-separated list. A cycle
stakes once and sums only incremental spin awards through the feature's end.
The report separates sampled mean, sample variance, hit rate and nominal
Monte Carlo uncertainty from exact integer-weight book statistics. It records
production source hashes and the loaded engine assembly hash. The optional
reference CSV must contain payout hundredths and integer weights, as in the
retained public Agent Rage v18 base table; comparison reports payout-CDF,
total-variation and tail-probability differences.

The user-selected reference target is mean `967/1000`, variance
`9415918833/25000000` bets squared, and positive-hit probability `1/5`, derived
from https://fair.engine.io/event/meta-gaming/agent-rage/18/base. Exact equality
of those moments does not establish identical payout distributions, bonus
frequencies, board behavior, or a certification. This tool does not enable
paid admission or deploy a release.

`calibrate_book.py` is a separate offline authoring step using only Python's
standard library. It constructs exact integer moment and payout-band weights;
no solver installation, network request or production Python dependency is
required. A calibration command is:

```powershell
python tools/FortuneForge.CipherProtocolMath/calibrate_book.py --corpus output/cipher-protocol/math-v3/corpus-1.json --reference games/CipherProtocol/math/reference/agent-rage-base-v18-payout-mass.csv --out output/cipher-protocol/math-v3/candidate-book.json
```

The authoring step reweights complete native variants; qualification above
independently regenerates their actual awards. Authoring output, measured samples
and exact integer constraints are separate evidence, and none enables release.
