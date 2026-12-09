# Neon native outcome-book authoring

This tool references only the Neon Nights game package. It samples the production
native kernel, resolves visible Nitro choices through that kernel, and enumerates
all 4,096 native refill stops for every legal reel of the selected losing Car
screens. It contains no alternative game engine or payout rules.

The resulting production books contain only positive integer weights, nonzero
seeds and five actual native reel stops. Payout histograms and best-EV choices are
offline analysis data. They are never runtime payout receipts.

## Generate native candidates

```powershell
dotnet build tools/FortuneForge.NeonMath -c Release
dotnet tools/FortuneForge.NeonMath/bin/Release/net10.0/FortuneForge.NeonMath.dll sample --out=output/neon-native-v22/candidates.jsonl --base=20000 --car=4000 --disco=1000 --car-losses=24 --dense=1200 --seed=20261208
```

`--book=base`, `--book=car` or a specific `disco-remaining-multiplier` key restricts
sampling. `--structured=N` adds legal stop combinations that concentrate actual
paying symbols and mix them with actual 777 windows. It is useful for supplying
body and tail values absent from a small random pool. `--car-losses=0` avoids
re-enumerating free-refill profiles when extending the winning Car pool.

Candidate seeds are reproducible. Definition objects and native strips are cached.
Dense or structured layouts pass through the same production rules as random
native stops. All-wild lines, bonus symbols, awarded-play progression, cascade
tiers, rounding and jackpot eligibility remain owned by the game package.

## Fit and inspect

```powershell
python -m pip install -r tools/FortuneForge.NeonMath/requirements.txt
python tools/FortuneForge.NeonMath/calibrate.py --candidates output/neon-native-v22/candidates.jsonl --reference <explicit-frozen-reference.csv> --out output/neon-native-v22/native-book-v22.json
```

The frozen input must match the designated SHA256 in `calibrate.py`. Its payout
units are hundredths of the initial wager. Calibration samples use a 100-point
wager so the native result is represented exactly in those units.

The linear program assigns unconditional paid-state mass, including every paid
Car and Disco play. Its equations conserve seven-play Car grants and retriggers,
all twelve Disco stages and their four native multiplier tiers. Base special
entry defaults to one in thirty base spins; both types retain a positive entry
share. Car candidates containing POWER and base candidates triggering both
specials are excluded from this model.

Default quality bounds keep Car at 40–70% of special entries and its retrigger
probability at 0.5–3%, well below critical reproduction. Car mean return remains
1.3–1.8x, gross hit 60–80%, profitable hit 20–50%, and original losing outcomes
eligible for a real free respin remain at least 20%. Native Nitro flags constrain
armed, expanded and visible-choice interactions. Disco mean return remains
1.8–3x with 25–55% paying plays. Return quantiles through P99.999 stay within 5%
of the reference; the histogram is a native fit rather than a copied atom table.

Earlier candidate files lacking Nitro flags can be enriched without changing or
re-enumerating their payout profiles: `enrich-car <input.jsonl> <output.jsonl>`.
Enrichment verifies each existing native fingerprint before adding the flags.

Before calibration, audit all initial Nitro-choice candidates with `audit-choice
--book=<existing-book.json> --candidates=<comma-separated-jsonl-paths>
--support-only --all-candidates --out=<choice-support.json>`. Pass that artifact
to calibration with `--exclude-choice-audits <choice-support.json>`. This excludes
every fingerprint, including seed aliases, having a zero-payout visible choice.
Remaining choices have positive immediate returns, so they cannot unlock a free
refill by deliberately forfeiting an award. `verify-native` also executes the
continuation guard for each selected native choice. A full continuation audit
without `--support-only` enumerates real refill outcomes when a zero choice exists.

Hard constraints match the frozen mean, second moment, paying probability,
profitable probability, exact-wager probability and 15,000x atom. Relative
histogram-bucket errors guide the rest of the payout shape. Concentration limits
and pooling equivalent native variants prevent a sparse LP solution from turning
into a handful of repeated screens. Disco physics is independent of remaining
plays, so nonterminal native variants are safely reused across stages of the same
starting tier. Stage-specific conditional weights and flow remain independent.

After integer rounding, the tool recomputes paid-state occupancy and the complete
mixture, rather than reporting the unrounded LP targets. It rejects rounded books
that exceed declared moment, entry, pacing, interaction or concentration
tolerances. Nearby Int32-safe denominators preserve rare-jackpot probability
more accurately than rounding every book to the same billion-ticket total.
It writes:

- The production `native-book-v22.json`, with all fifty keys and Int32-safe totals.
- `.report.json`, with actual rounded moments, quantiles, occupancy, entries and
  explicitly unreachable books.
- `.payout-mass.csv`, the analytical rounded payout distribution under max-EV
  Car reel selection and max visible Nitro choice.
- `.respin-policy.json`, an offline choice map for production-path verification.

The report is an analytical fit to native outcomes. Production replay, settlement,
all-wager homogeneity and release-path checks remain separate required validation.
Rare jackpots require exact probability/moment checks; a modest random sample
will usually miss them. The bootstrap bankroll method in SlotMath is not part of
the frozen reference contract and must not be presented as a matched target.

## Verify the committed runtime book

`npm run verify:neon-math` regenerates every selected native outcome directly
from the runtime book, enumerates its legal Car refill distributions, checks
Nitro choices for better losing-choice continuations, and certifies the rounded
paid-state profile. CI runs this C# gate without Python or authoring output files.
Use `verify-native --out=<report.json>` to save the complete certificate.

Optional `--candidates=<input1.jsonl,input2.jsonl>` also checks the offline
authoring fingerprints and metadata. For an execution sample, add
`--samples=100000 --policy=<book>.respin-policy.json --seed=20261208` after
rebuilding against that exact embedded book. Sampling exercises public weighted
selection and replay; it does not replace the exact rare-tail certificate.
