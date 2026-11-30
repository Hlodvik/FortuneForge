# Nightwire reference math audit

Reviewed 2026-11-29 against the retained REA Agent Rage v20 client and
Nightwire's then-current `cipher-protocol-math-v1` implementation. The audit
was read-only. The authorized 2026-11-30 follow-up below implements the
confirmed Laser correction as math v2; it does not measure Nightwire's return.

## Result

All 30 published per-way paytable values match Nightwire. The reference
advertises 96.7% RTP and a 15,000-times round cap. Nightwire implements that
cap, but its independent provisional symbol and feature weights have not
been calibrated or shown to produce 96.7% RTP. Matching awards does not
establish matching outcome frequencies, volatility or return.

The confirmed v1 Laser gap affected positions available to a later Decoy and
therefore the paid result. Math v2 corrects it with stable downward gravity
and top refills. The probability weights remain provisional.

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

## What remains unknown

The captured startup response contains balance, wager levels, mode costs and
account/jurisdiction metadata. Its complete inspected schema does not include
reel strips, symbol probabilities or feature-weight tables. The private
backend was not in scope or available in these captures.

The weighted random symbol pools near 2,812,412–2,812,900 feed placeholder
boards, spinning padding and top/bottom sentinel art. Reveals instead consume
the server's board, gadget targets and win entries near 2,915,220–2,918,700.
Copying those decorative pools would not reproduce the paid probabilities.

Still unresolved: authoritative board/reel distributions; Intel stack, gadget
and Chip frequencies; exact target/collision policies; additional starting
gadget or Elite distributions; backend rounding; and independent proof of
the advertised RTP and mode odds. Normal/Super/Epic names and prices do not
establish any hidden starting-bar distribution.

## Nightwire's provisional model and gaps

`CipherProtocolDefinition` and `CipherProtocolEngine` currently use twenty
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

The current model is `cipher-protocol-math-v2`. Existing pending operations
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

Paid release is blocked. An isolated analysis runner referenced the production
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
that the current provisional distribution fails the paid-release gate.

The ignored reproducible runner and raw source-hashed results are under
`output/cipher-protocol/math-release-review/`. The general slot-math runner
does not dispatch this native game. No calibrated profile has been selected.
Keep `CipherProtocol:AllowNewPaidRounds` false while the gate fails. Any
probability calibration requires an explicitly authorized target, a new math
identifier, preservation of exact v1/v2 weights and draw bounds for historical
replay and in-progress rounds, and fresh complete-cycle measurements through
the production engine before new paid admission is enabled.
