# Prismfall v4 mathematics

The server settles one paid round at a time. Each point is worth one cent.
A round costs 50 to 50,000 points in steps of 50. The same wager applies
to every award in the round. Respins do not deduct a second wager.

## Reel and line rules

Each unlocked reel draws an independent uniform stop on a twelve-position
circular strip. The visible window begins at that stop and includes the
next two symbols. The server publishes fourteen paths in `PrismfallEngine.Rules`.
Matching starts at either edge and continues until a different symbol
appears. Each line pays its higher award once, breaking ties to the left.
All winning lines add together.

| Line | Path from left to right, top row 1 | Minimum match | Multiplier |
| ---: | --- | ---: | ---: |
| 1 | 2 2 2 2 2 | 3 | 0.5× |
| 2 | 1 1 1 1 1 | 3 | 1× |
| 3 | 3 3 3 3 3 | 3 | 1.5× |
| 4 | 1 2 3 2 1 | 3 | 2× |
| 5 | 3 2 1 2 3 | 3 | 3× |
| 6 | 1 1 2 3 3 | 3 | 3.5× |
| 7 | 3 3 2 1 1 | 3 | 4.5× |
| 8 | 2 1 2 3 2 | 5 | 5× |
| 9 | 2 3 2 1 2 | 5 | 10× |
| 10 | 1 2 2 2 1 | 5 | 15× |
| 11 | 3 2 2 2 3 | 5 | 25× |
| 12 | 1 2 1 2 1 | 5 | 50× |
| 13 | 3 2 3 2 3 | 5 | 75× |
| 14 | 2 1 2 1 2 | 5 | 95× |

| Symbol | Amethyst | Sapphire | Emerald | Citrine | Gas giant | Sun | Supernova |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Share of wager | 12% | 20% | 28% | 40% | 48% | 60% | 100% |

The line award is the wager times the symbol share times the line multiplier.
The sun and gas giant keep the historical identifiers `crown` and `orange`.
A 50-cent wager with three amethysts on line 1 pays 50 × 0.12 × 0.5 = 3 cents.
Five supernovas on line 14 pay 95 times the wager. The server uses integer
arithmetic and rejects fractional-cent awards.

The first seven paths have distinct three-reel patterns from either edge.
Three, four or five consecutive matches earn the same prize on a Match 3
line. The remaining seven paths require all five symbols. For any given
symbol each Match 5 award is larger than each Match 3 award. Across symbols,
a supernova on line 7 pays more than an amethyst on line 8.

On each step the server independently tests for a new expansion using the
number of already locked reels. If the test succeeds, one unlocked interior
reel and one of its visible rows are selected uniformly. Its single wild
expands to substitute on all three rows before scoring. That reel stays
wild for the rest of the round. Every expansion adds one respin, including
the third. The first step without an expansion pays normally and ends the
round. The outer reels never expand.

## Exact distribution

The first expansion starts on **8.40% of paid rounds**, or 21 in 250
on average. The chance of another expansion depends only on the locked
reels. These probabilities are conditional on reaching each step.

| Locked reels | Chance of a new expansion | Exact probability |
| --- | ---: | --- |
| 0 | 8.40% | 21 / 250 |
| 1 | 35.99742% | 136726333149325289 / 379822628043851076 |
| 2 | 32.97072% | 1126991248361538961 / 3418158328733132225 |
| 3 | 0% | 0 / 1 |

Counting the additional expansions on respins gives an average of
12.4207 newly expanded columns per 100 paid rounds. A column held across
several screens counts only when it first expands.

The server compares successive uniformly drawn base-65,536 digits with the
exact fraction. On a tied digit only the remaining fraction is compared.
This avoids probability rounding and preserves the platform replay format.

To derive the weights, enumerate screens under each set of locked wilds.
For exactly 0, 1, 2 or 3 expansions, let h be the chance of any award
in the round and r be the mean award divided by the wager. Average over
the equally likely wild orders. With x and y the probabilities of reaching
at least two and three expansions per paid round, the four weights are
`[0.916, 0.084 − x, x − y, y]`. Solve `Σ weight × h = 0.226` and
`Σ weight × r = 0.9609` for x and y. The two continuation probabilities
are x / 0.084 and y / x.

The exhaustive test covers 316,368 stop combinations across all eight wild
masks in v4, 46,656 in v3, 1,553,664 in v2 and 1,257,728 in v1. For each mask, every
stop tuple has equal probability. Independent screens combine by adding
expected awards and multiplying miss probabilities. The test follows
every expansion branch with exact integers, checking a **96.09% theoretical
return**, **22.60% chance of any positive award per paid round** and
**500× maximum round award**. An award smaller than the wager is a hit.
Individual sessions can differ considerably. These are original strips,
payouts and probabilities designed for those aggregate targets.

## Historical replay

New paid rounds use `prismfall-v4`. Recovery of `prismfall-v3` retains the
original seven paths, eight-stop strips, one-cent units and red seven.
Its gas giant pays 40%, citrine 48%, seven 60% and sun 80%. V3 starts
expansions on 8.4% of rounds, with subsequent chances of approximately
24.39866% and 16.58377%.

Replay of v1 and v2 uses the original
ten paths, length-based paytable and 25-cent points. Historical wagers
were 2 to 2,000 points in steps of two. Their outside and adjacent reels
use the original 16-stop strips.

The `prismfall-v2` center strip repeats the last four v1 positions
(crown, crown, seven, seven). V2 starts a feature on 8.4% of rounds with
continuation chances of approximately 21.21088% and 10.93571%.

Replay of `prismfall-v1` retains its 16-stop center strip, original
weights, draw bounds and rules digest. Its initial expansion rate was
approximately 5.36554%, with continuation chances of 39.90191% and
12.5%. All versions use the recorded version's rules, strips, draw bounds
and probability data. Unknown versions fail before any draws.

Run the deterministic checks from the repository root.

```powershell
dotnet test games/OceanOdyssey/tests/FortuneForge.Games.OceanOdyssey.Tests --filter "FullyQualifiedName~PrismfallMathTests|FullyQualifiedName~PrismfallEngineTests"
```
