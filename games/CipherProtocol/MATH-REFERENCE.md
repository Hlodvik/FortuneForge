# Nightwire reference math audit

Reviewed 2026-11-29 against the retained REA Agent Rage v20 client and
Nightwire's then-current `cipher-protocol-math-v1` implementation. That audit
was read-only. The authorized 2026-11-30 follow-up below implemented the
confirmed Laser correction as math v2 and measured its provisional return.
The 2026-12-08 follow-up additionally recovered the reference's public
base-mode payout distribution. Client build v20 and math version 18 are
different version identifiers.

## Result

All 30 published per-way paytable values match Nightwire. The reference
advertises 96.7% RTP and a 15,000-times round cap. Nightwire implements that
cap. Its historical v1/v2 independent provisional symbol and feature weights
were not calibrated to 96.7% RTP and failed the November return audit.
Matching awards alone does not establish matching outcome frequencies,
volatility or return.

The confirmed v1 Laser gap affected positions available to a later Decoy and
therefore the paid result. Math v2 corrects it with stable downward gravity
and top refills. The v2 probability weights remain provisional. Later version
qualification must be assessed separately from that historical audit.

The local v3 book now matches the published base-v18 **96.7% RTP**, exact
variance, **20% paying-round rate** and maximum-award probability. Every
shipped entry has been regenerated through the production engine at all six
legal wagers. The v3 qualification and remaining reference limits are below.
New live paid rounds remain disabled; no deployment is part of this change.

## Evidence and scope

- Retained main script:
  `C:/Users/Lctiv/.codex/analysis/cipher-protocol-reference-20261129/main-inline-v1/files/main.js`.
- Script SHA-256:
  `fcc6ef91c7d8b870add9d8c79960b26e9b7226c4f0df6b26a495f07270920e95`.
- REA supplemental capture:
  `ev_27d9b09689af8e5a360b2e970cccbf811308f310fa438cac8e53fdffffa4b429`.
- Original static analysis:
  `ev_a038fe71d24a3341579d88f7a249deb31515f99ab86d9c909d542f990345a9b3`.
  Its timeout and incomplete semantic coverage remain applicable.
- This audit reused that analysis through REA `inspect_analysis_view`:
  `ev_cf22fe393f262303163f0847662e8d546bdba2744cca66d8d20286d8fe6ceaf8`.
  The summary view was exhausted; this does not make the parent analysis
  complete. Its receipt is under
  `output/cipher-protocol/math-reference-review-20261129/`.

The findings below combine manual inspection of that exact captured script,
captured symbol images and startup-response shapes with an independent
comparison of the local server implementation. Offsets are zero-based
character positions in the retained script. No remote rounds were generated
or replayed, and no private backend source was recovered.

## Published paytable

The actual game configuration near offset 3,014,750 declares `totalBet: 100`.
Its integer pays, divided by 100, give these per-way multiples of the base
wager. This comparison checks every entry against
`CipherProtocolDefinition.Rate`; all 30 match.

| Reference symbol | Nightwire subject | 3 reels | 4 reels | 5 reels |
|---|---|---:|---:|---:|
| H1 | Device | 1 | 3 | 9 |
| H2 | Charge / C4 | 0.8 | 2.4 | 7 |
| H3 | Grenade | 0.6 | 1.8 | 5 |
| H4 | Radio | 0.5 | 1.5 | 4 |
| H5 | Cash | 0.4 | 1.2 | 3 |
| L1 | A | 0.2 | 0.6 | 1.5 |
| L2 | K | 0.2 | 0.5 | 1.2 |
| L3 | Q | 0.1 | 0.4 | 1 |
| L4 | J | 0.1 | 0.3 | 0.8 |
| L5 | 10 | 0.1 | 0.3 | 0.6 |

The H/L subject mapping was checked against the captured symbol images,
including H1 Device versus H3 Grenade. English help near offsets
3,057,300–3,066,200 describes five reels, four rows, 1,024 base ways,
three-or-more adjacent reels from the left, Wild substitution, and an extra
five-reel all-Wild award at the top symbol's value. Hacker's per-reel
multiplicity increases the ways count, with different reels multiplying.

## Published bonus and gadget rules

- Three, four or five Scatters award eight, ten or twelve free spins. Each
  Scatter during the bonus adds one spin, with 30 total awarded spins per
  round. See help near 3,060,907 and 3,062,097.
- Intel stacks contain one, two or three units. Three charge steps activate
  a gadget; empty bays can reveal duplicate gadget types. Base charge resets,
  while bonus charge and the triggering bar carry. Chips occur in free spins
  and keep the affected column Elite for that bonus.
- EMP affects its reel and a second reel when Elite. Drone places two Wilds,
  or four when Elite. Hacker supplies two or three symbol copies. Laser
  removes one or two lowest available symbol types while protecting H1–H3.
  Decoy copies Wilds to a horizontal neighbor, or both sides when Elite.
- Special-symbol collection uses gravity/refill; gadget resolution is EMP,
  Drone, Hacker, Laser, Decoy, followed by the final paying board.
- English help near 3,065,550–3,065,689 advertises the 15,000-times cap and
  96.7% RTP. The client consumes server wins and cumulative amounts; these
  declarations are not a recovered backend payout engine.

## Optional paid modes: declared facts only

The actual game's cost table is at offset 3,014,803, and English help at
3,062,346–3,063,747. These modes are not implemented in Nightwire.

| Mode | Declared cost | Published behavior or probability |
|---|---:|---|
| Base | 1× | Ordinary paid spin |
| Extra Bonus Chance | 3× per spin | Advertises five times the base bonus-trigger chance; base probability absent |
| Super Chance | 10× per spin | Only four- or five-Scatter bonuses can trigger; mix absent |
| Mini Meta Spin | 100× per spin | Zero to five gadgets; count/type distributions absent |
| Meta Spin | 1,000× per spin | Three to five gadgets; each advertised as 50% likely Elite |
| Bonus | 100× | Guaranteed three-Scatter trigger |
| Super Bonus | 250× | Guaranteed four-Scatter trigger |
| Epic Bonus | 1,000× | Guaranteed five-Scatter trigger |
| Mystery Spin | 500× per spin | 80% no bonus, 10% four Scatters, 10% five Scatters |
| Mystery Bonus | 500× | 45% three Scatters, 45% four Scatters, 10% five Scatters |

Separate confirmation dialogs advertise maximum-win chances of 1 in 100
for Mystery Spin, 1 in 765 for Mystery Bonus, and 1 in 182 for Meta Spin
(near 3,064,851, 3,065,061 and 3,065,264). These are published claims, not
independently verified probabilities. Generic shared-widget sample settings
elsewhere in the bundle describe a different example game and were excluded.

## Limits of the retained client capture

The captured startup response contains balance, wager levels, mode costs and
account/jurisdiction metadata. Its complete inspected schema does not include
reel strips, symbol probabilities or feature-weight tables. The private
backend was not in scope or available in these captures. The public fairness
payout table discovered on 2026-12-08 adds aggregate outcome probabilities;
it does not reveal the missing board or feature-generation rules.

The weighted random symbol pools near 2,812,412–2,812,900 feed placeholder
boards, spinning padding and top/bottom sentinel art. Reveals instead consume
the server's board, gadget targets and win entries near 2,915,220–2,918,700.
Copying those decorative pools would not reproduce the paid probabilities.

Still unresolved: authoritative board/reel distributions; Intel stack, gadget
and Chip frequencies; exact target/collision policies; additional starting
gadget or Elite distributions; backend rounding; and independent execution
proof of the advertised mode odds. The published base-mode weighted table
now allows exact calculation of its own RTP, variance, hit rate and payout
tail. Normal/Super/Epic names and prices do not
establish any hidden starting-bar distribution.

## Nightwire's historical v1/v2 provisional model and gaps

The native v1/v2 paths in `CipherProtocolDefinition` and `CipherProtocolEngine` use twenty
independent weighted cell draws, with identical pools across reels and rows.
The pre-ban weight totals are 98 for base spins, 99 for bonus spins and 90 for
paying-only refills. Bans remove symbols and re-normalize the remaining pool.
Intel stacks use 70/25/5 weights, and gadget types have uniform one-in-five
selection. These are original provisional choices, not recovered reference
probabilities.

Independent cell draws can also produce more than five Scatters; the local
engine treats five or more as the twelve-spin trigger. Any additional
reference reel-placement constraints have not been recovered.

The retained v1 Laser replacement-in-place behavior differs from the
reference's tumble/refill description near 3,068,060; math v2 corrects it.
Triggering a bonus also clears the local Laser ban list; whether the
reference's wording about the remainder of a round covers that transition
still needs confirmation. Second-reel EMP selection, Drone collisions and
Decoy direction/collision choices remain original decisions.

Existing tests establish their mechanical, cap, persistence and replay
invariants, including structural runs over 1,200 spins. They do not measure
RTP, volatility or hit frequencies. Future paid-rule corrections must retain
historical replay and be handled as deliberate math changes.

## Authorized v2 correction, 2026-11-30

The reference's `mH` and `fH` helpers near offsets 2,819,933 and 2,818,254
remove the union of selected types in one pass, preserve survivor order,
compact downward and prepend the server-provided replacements. V2 now uses
the same gravity operation as ordinary special collection, with a separate
Laser removal event followed by authoritative drop/refill metadata. The
existing paying-only refill pool is retained; the private reference refill
weights are not established by its client.

The model introduced by this correction is `cipher-protocol-math-v2`. Existing pending operations
and active bonuses remain on their saved model. Only a newly admitted cash
round upgrades an idle v1 account and its operation's starting snapshot to
v2, in one store transaction before reservation and outcome generation.
Game, API and storage identifiers remain unchanged. Response envelopes use
the actual persisted or outcome model, and replay selects the saved model.

An actual pre-change v1 Laser-to-Decoy round was captured before editing the
engine. Its golden JSON fixture has SHA-256
`1711607375fe8259ccadb3f0179543d1878c6f0f9221bbf226305d1d77c15c16`.
The automated deterministic fixture produces 97,200 cents under v1 and
129,600 cents under v2 from the same 28 recorded choices: gravity moves a
Wild down before Decoy copies its row. This is a regression fixture, not an
interactive outcome override or a measured return. Tests cover the original
archive's exact bytes and replay, Elite union removal, later-gadget targets,
version admission, pending recovery and once-only settlement.

## Production v2 return audit, 2026-11-30

This audit blocked paid release. An isolated analysis runner referenced the production
domain project directly, began 250,000 paid base cycles per wager and resolved
every earned bonus using engine-returned state. Stakes count the base wager
once; awards sum each spin's incremental `WinCents`. No live accounts or funds,
interactive outcome overrides, probability edits or alternate gameplay engine
were used.

| Wager | Seed | Base cycles | Earned bonus spins | RTP | Base contribution | Bonus contribution |
|---|---:|---:|---:|---:|---:|---:|
| R1 | 20261130 | 250,000 | 2,673 | 133.42328% | 117.76124% | 15.66204% |
| R5 | 20261131 | 250,000 | 2,521 | 128.86528% | 117.31616% | 11.54912% |
| R50 | 20261132 | 250,000 | 3,034 | 129.81828% | 117.75148% | 12.06680% |

Base payouts alone exceed the repository's strict observed-RTP-below-95%
ceiling. All 758,228 sampled engine spins passed the checked cap and outcome
contract invariants; 8,980 recorded-draw replays matched. Passing those checks
does not establish acceptable return. Rare capped wins produce wide sampling
intervals, so these results are not an RTP certification. They do establish
that the v2 provisional distribution fails the paid-release gate.

The ignored reproducible runner and raw source-hashed results are under
`output/cipher-protocol/math-release-review/`. The general slot-math runner
does not dispatch this native game. No calibrated profile had been selected
at the time of that audit. `CipherProtocol:AllowNewPaidRounds` remained false. Any
probability calibration requires an explicitly authorized target, a new math
identifier, preservation of exact v1/v2 weights and draw bounds for historical
replay and in-progress rounds, and fresh complete-cycle measurements through
the production engine before new paid admission is enabled.

## Authorized reference target, 2026-12-08

The user requested the reference's RTP and volatility. For Nightwire this
explicitly selects 96.7% rather than the earlier generic below-95% release
criterion. It does not authorize a deployment or enable new paid admission.

The [publisher](https://metagamingslots.com/) describes Agent Rage as **High** volatility. Engine's
[public catalogue](https://fair.engine.io/catalogue) identifies active math
version **18**, base mode. Its documented
[public weighted payout table](https://fair.engine.io/event/meta-gaming/agent-rage/18/base)
contains 242,478 rows covering exactly 30,000,000 positive integer weight
units. The captured bytes have SHA-256
`fcf29cb355e05a744626a34cfd281c28db3dc2dc8d6a0c0e4c3f712f7e19b021`.
Every range is contiguous, every event index sequential, and every payout
nonnegative. This capture used no seeds, spins, private endpoints or account
credentials. API documentation is at
<https://studio.engine.io/fair/api>.

Summing the weighted payouts with exact rational arithmetic gives:

| Complete paid-round metric | Reference base v18 |
|---|---:|
| Expected payout / wager (RTP) | 0.967 = **96.7%** |
| Second moment, in wager squared | 377.57184232 |
| Variance, in wager squared | **376.63675332** |
| Standard deviation, in wagers | **19.4071315067425665…** |
| Positive payout | **6,000,000 / 30,000,000 = 20%** |
| Zero payout | 80% |
| Payout strictly above the wager | 3,216,646 / 30,000,000 |
| Maximum payout | 15,000 times the wager |
| Maximum payout probability | **9 / 30,000,000**, approximately 1 in 3,333,333 |

The mean is exactly `967/1000`; variance is exactly
`9415918833/25000000`. These describe the published weighted distribution,
not a sampled observed return. Its base outcome already includes its full
award; adding bonus awards again would double-count the target.

Raw responses, the capture manifest, rational calculations and payout-mass
CSV are retained under
`output/cipher-protocol/reference-math-20261208/`. This supersedes the earlier
claim that aggregate base return and volatility were unavailable from public
data. It does **not** establish the private mapping from boards, gadget
targets or bonus paths to those payouts. None of the four documented public
API routes provide full board/gadget event-sequence books. In particular,
bonus-trigger frequency cannot be inferred from `event/start/end/payout`
rows. Matching selected moments and payout bands is not proof of identical
full distributions or feature frequencies.

## Versioned native round book, math v3

`cipher-protocol-math-v3` selects an original complete Nightwire native-v2
cycle from `src/FortuneForge.Games.CipherProtocol/Data/round-book-v1.json`.
The shipped book contains **94,140 distinct native seeds**. Its SHA-256 is
`fccf70eb1a7db40b26d22e9a9a9935a5809b603a8a93c635ce83fab49924e393`;
the canonical ordered `seed:weight:cycleAwardTenths` digest, checked by the
production loader, is
`b54960b686118113e925fdacbf68714d6d9235fb7a8fce3d975f755eb5ce60e9`.

The authoring corpus regenerated one million original native-v2 paid cycles
using the production engine and frozen PCG-XSH-RR32 stream 54. Each cycle
includes its cash spin and every earned bonus spin. The integer calibration
preserves the public reference's total mass, first two moments and payout
bands. A rational projection, largest remainders, two unit transfers and an
exact lattice repair produce the final weights without a numerical solver
dependency. Multiple original seeds share common payout classes; loss rounds
are not collapsed to a single board. The production loader independently
checks exact target sums and the canonical digest.

Independent enumeration of the frozen JSON finds **32,768 zero-return native
seed variants**, **1,042 positive-mass payout classes**, and a largest single entry
weight of 1,711 / 30,000,000. The maximum difference between the two cumulative
payout distributions is 7,971 / 30,000,000, or **0.02657 percentage points**;
their total variation distance is approximately 0.261307%. These are exact
weighted-distribution comparisons rather than sample confidence estimates.
The selected book's bonus-trigger weight is 61,688 / 30,000,000. Reference
bonus frequency remains unavailable, so no equality claim is made for that
feature metric. The independent figures are retained in
`output/cipher-protocol/math-v3/frozen-book-statistics.json`.

After an admitted cash wager is reserved, the package's existing
cryptographic random source selects one of 30,000,000 integer weight
positions. The selected seed reproduces the
native cycle's real boards, gadget events, paying ways, bonus progression and
awards. Declared book payouts are checked against that production result;
they do not replace its win calculation. The selected plan persists with
the bonus. Each subsequent earned spin follows that plan with its original
wager and settles only its incremental award through the existing platform
wallet protocol. There is one random book selection per paid cycle and no
new selection on a bonus spin or a recovered operation.

Historical v1 and v2 parameters, draw bounds and replay paths remain frozen.
Pending operations and active bonuses continue on their saved math version.
The existing admission transaction upgrades an idle historical account only
when it admits a new cash round; failed admission leaves that account intact.
Optional plan and book-receipt fields are omitted when null, preserving the
old serialized archives. The stable game, API, route and storage identifiers
are unchanged.

The actual packaged backend path remains `GameWorkerModule` →
`AddCipherProtocolPaidGame` → package-owned `CipherProtocolRoundService` and
`CipherProtocolEngine`, with the generic platform wallet port. The local
harness mounts these same paid endpoints and engine using loopback-only
authentication, isolated test funds and an in-memory store. The browser
continues to present server outcomes; it does not choose the book entry,
calculate authoritative awards or advance persisted bonus state.

The complete paid-flow suite passes **56 tests**, with **five Firestore
outbox integration cases skipped** because no emulator was configured.
Coverage includes both historical models at every pending-operation stage,
serialized v3 cash and bonus recovery, lost wallet completion replies,
locked bonus wagers, once-only settlement and immutable replay after the
account advances. These tests establish the checked local request and
settlement behavior; the skipped cases are not claimed as executed evidence.

## Exhaustive v3 qualification, 2026-12-08

The source-hashed Release analysis in
`output/cipher-protocol/math-v3/book-qualification.json` regenerated every
book entry through the current production engine at **R1, R2, R5, R10, R20
and R50**. Every cycle followed the engine-returned bonus state to completion
and summed only incremental awards. The automated selection of each entry
is confined to this analysis; interactive local testing uses ordinary paid
selection and isolated test funds.

| Checked scope | Per wager | All six wagers |
|---|---:|---:|
| Complete native paid cycles | 94,140 | **564,840** |
| Engine spins including earned bonuses | 103,807 | **622,842** |
| Recorded-draw receipt replays | 9,762 | **58,572** |
| Declared payout / actual engine mismatches | 0 | **0** |
| Checked contract violations | 0 | **0** |

The exact weighted sums, together with these actual per-entry award checks,
establish the shipped profile's 96.7% mathematical return and variance
376.63675332 at every legal wager under the production uniform-index port.
This is a finite-distribution calculation, not an RTP estimate from a short
simulation or a third-party certification. Matching these aggregate metrics
does not establish the reference's private feature probabilities.

The qualification report SHA-256 is
`6444e05f235464ec28a4789cf20bd427a5e08e916a55d81e29c5e1984cf2a583`.
It records the book, domain source and assembly hashes. The actual local paid
HTTP route and production client validators also accepted a v3 R5 cash round
with an identical retry reply and a single R5 debit; evidence is retained in
`output/cipher-protocol/math-v3/http-contract-smoke.json`.

## Seeded v3 regression samples

The separate `output/cipher-protocol/math-v3/measurement.json` run sampled
250,000 complete paid cycles per wager through the same frozen production
assembly. It recorded **766,601 engine spins** and **17,351 matching receipt
replays**, with no checked contract or cap violations.

| Wager | Seed | Paid cycles | Observed RTP | Observed paying-round rate | Sample payout standard deviation |
|---|---:|---:|---:|---:|---:|
| R1 | 20261208 | 250,000 | 99.92092% | 19.9868% | 17.4083 wagers |
| R5 | 20261209 | 250,000 | 90.77712% | 20.0880% | 13.2005 wagers |
| R50 | 20261210 | 250,000 | 95.55336% | 19.8840% | 13.9577 wagers |

These are observations, not the exact mathematical return or volatility.
No maximum awards appeared in this sample. Rare-tail coverage is limited:
all three sample standard deviations are below the exact 19.4071315… value,
and the R5 nominal normal-approximation interval based on its sample variance
excludes 96.7%. No claim is made that all such intervals pass or certify the
target. The exact integer calculation and exhaustive actual-award checks
above provide the finite-book evidence. The sample report SHA-256 is
`ed14a26e144c04eb78b52a79304e406ae62631ea112c6ce399220002d69d7a38`;
its source and assembly hashes match the exhaustive qualification.

## Local release status

Implementation and qualification are local. The stable live game route is
unchanged, and `CipherProtocol:AllowNewPaidRounds` remains false in the live
configuration. No release or production wallet activity was performed for
this work.
