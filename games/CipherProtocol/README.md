# Nightwire

An original graphic novel spy slot, built locally from the user's approved
mockups and an event-by-event study of the Agent Rage reference, including
REA capture and analysis of its public v20 browser client. Nightwire is the public
title; the existing package paths and identifiers remain stable. Runtime ID:
`cipher-protocol-v1`. Current math is `cipher-protocol-math-v3`. Existing v1/v2
operations and bonuses retain their saved rules and historical replay.

The client owns the screen, symbols, input, response validation, recovery and
ordered presentation. The domain package owns authoritative outcomes and a
recorded random-draw replay. The server package owns admission, persisted state,
idempotency and settlement through the platform wallet. Hosting remains in the
existing application; this work creates no hosting project or deployment.

The user's current target is the reference's 96.7% RTP and payout volatility.
The public Agent Rage math-v18 base-mode payout table supplies an exact mean
of `967/1000`, variance `9415918833/25000000` bets squared, standard deviation
`19.4071315067` bets and 20% positive-payout rate per complete paid round.
Math v3 matches those statistics, the 10.7221533333% profit rate, the specified
payout-band probabilities and the 15,000-times cap probability of 9/30,000,000.

V3 selects one of 94,140 original complete native-v2 cycles using server-side
cryptographic weighted selection. Its immutable book contains native seeds
and integer weights. The production engine regenerates every board, gadget,
winning way and earned bonus spin; payout metadata never replaces evaluation.
The selected plan persists across the bonus, retries and reconnects, with one
cash wager and once-only incremental settlement. Its canonical entry hash
freezes both seed order and weights. There are 32,768 zero-return variants;
no single entry has more than 0.005704% probability.

The original v2 distribution measured 128.87%–133.42% in the historical audit
and remains available only for historical replay and already-admitted rounds.
The Dec8 target deliberately supersedes the old below-95% target for Nightwire.
Production new-round admission remains disabled pending a separately requested
release. Local tests use the same production implementation and paid service
with isolated storage, accounts and test funds.

See [REFERENCE.md](REFERENCE.md) for observed behavior, sources and design
decisions where the reference leaves details unknown. Artwork is original and
kept as separate static background, symbol and gadget layers; game events are
animated in the client rather than generated as whole-screen video.
The retained REA evidence, exact client digests and analysis limits are recorded
in [REA.md](REA.md).
The [math reference audit](MATH-REFERENCE.md) records the source table, exact
distribution proof, qualification evidence and remaining feature-rule limits.
The [math tool](../../tools/FortuneForge.CipherProtocolMath/README.md) regenerates
native candidates, calibrates exact integer weights and qualifies the actual
production engine. Matching these statistics does not establish identical
individual payout probabilities or private gadget and bonus frequencies.

Math v2 corrects Laser gravity: all selected types are removed together,
survivors fall in stable order, and paying replacements enter at the top
before Decoy and win evaluation. V3 retains that native evaluator and its
original round sequences while replacing their selection probabilities.
New cash-round admission adopts v3 atomically; an existing pending operation
or active bonus finishes using its saved version. Original v1/v2 results are
retained as byte-checked automated fixtures.

## Cabinet presentation

Reels travel as continuous strips inside column masks. A short upward windup
leads into downward scrolling; each column then brings in its authoritative
four-symbol result and settles separately. The presentation uses the retained
normal reel profile and waits for a valid paid reply before landing. The
following gadget events start after the last reel settles. Moving filler art
has no effect on results, awards or persisted state.

The client resolves one shared presentation plan for the event queue, visual
effects and sound score. Individual Intel papers launch, arrive and decode
the three cipher keys on their reel's encrypted mission terminal. The
terminal identifies a dim gadget projection at partial charge, scans on
Intel arrival, deploys the fully decoded gadget, then fades and re-keys.
Elite terminals use amber accents. The terminal presentation replaces the
earlier garage shutters and their shared upper metal frame; recovered charge
and the retiring gadget still follow the existing event commit boundaries.
An optional server-owned
`beforeGadgets` snapshot supplies the exact starting charge when an already
settled operation is recovered. Legacy replies remain readable without
inventing missing prior charge. Extra-spin labels use the optional server
`awardedSpins` value after the award cap, rather than counting scatter cells or
guessing from messages. A legacy reply without that value shows the known
remaining-spin count.

Paying symbols use adapted one-second win envelopes; other cells dim. Hacker
shows the server-provided two or three symbol copies. Paid-way labels show
their server-awarded cents and ways, then update the footer. BIG / MEGA / EPIC /
MAX use the reference's consumed tier thresholds and counter durations, with
Continue handling for manual tiers. The ordinary bonus total has its own
counter; a presented MAX does not produce a duplicate total panel. All values
remain display-only and end at authoritative integer-cent amounts.

Spin queues at most one next operation while a round is being presented.
Repeated presses do not accumulate wagers or shorten the current animation.
The queued intent starts from the latest settled session after presentation
and any required win or bonus continuation finish. Explicit win-panel controls
remain separate. Failed requests, session changes and leaving the game clear
the queued intent; recovery does not implicitly request another cash round.

New accounts start with R5 selected. The server remembers the wager of the
last settled operation; a selection that was never played does not replace
it. An active bonus or pending recovery keeps its own locked wager. Existing
accounts without that preference can recover it from their own settled
operation journal.

The operative's radio reacts to larger server-awarded wins with one graphic
novel speech bubble and an original radio-processed spoken line: Excellent
at 5 times the wager, Package secured at 25 times, and Mission success at
100 times. Only the highest qualifying line plays for a spin. These are
presentation thresholds and do not change outcomes or awards.

Cabinet audio now uses 45 complete reference Ogg/Vorbis files extracted
unchanged from REA's retained v20 capture, as requested by the user. A local,
replaceable asset registry binds the clips to shutters, papers, gadgets,
impacts, tumbles, UI and win events. The source music and count loops use their
full file bounds. Scheduled starts and voices are cancelled on skip, mute,
failure, navigation and teardown; ordinary one-shot tails may finish naturally.
The procedural sound bank remains an explicit alternative.

The redesign pack at `output/cipher-protocol/reference-audio-20261129/`
includes every original OGG, a matching PCM WAV copy, durations, hashes and a
cue map. Replacing a clip at its registered path lets redesigned audio retain
the same event binding. Source audio provenance is recorded in
[assets/SOURCE.md](client/FortuneForge.Games.CipherProtocol.Client/src/assets/SOURCE.md).

The [asset review](samples/effects/README.md) exposes every sprite still and
individual sound cue without any rounds, wagers, accounts or outcomes. The
single-image comic symbols use adapted whole-symbol envelopes rather than
reusing the reference's multi-part skeletal artwork. This is presentation work;
the provisional math and remaining gameplay scope below are unchanged.

## Run locally

From the repository root, build the client with
`npm run build --workspace @fortuneforge/games-cipher-protocol`.
Start the isolated paid-flow service with
`dotnet run --project games/CipherProtocol/samples/FortuneForge.Games.CipherProtocol.LocalHarness`.
In a second terminal run
`npx vite --config games/CipherProtocol/samples/web/vite.config.ts`.
Open `http://127.0.0.1:5178`. The host obtains its test identity from the
loopback-only service and injects neutral authenticated transport into the
production client. Test funds and in-memory persistence reset with the harness.

There is no public demo, free-play route, forced bonus control or alternate
gameplay engine. Wagers, outcomes, bonuses and reserve/completion settlement
follow the production implementation.

## Verification

- Domain tests: `dotnet test games/CipherProtocol/tests/FortuneForge.Games.CipherProtocol.Tests`.
- Paid-flow tests: `dotnet test games/CipherProtocol/samples/FortuneForge.Games.CipherProtocol.LocalHarness/Tests`.
- Client checks: `npm run check --workspace @fortuneforge/games-cipher-protocol`.
- Client tests: `npm test --workspace @fortuneforge/games-cipher-protocol`.
- Local host types: `npx tsc -p games/CipherProtocol/samples/web/tsconfig.json`.

These establish their named scopes. The local browser host has exercised real
requests through the production round service with isolated test funds.
Firestore settlement, retry recovery and atomic analytics outbox cases have
been exercised against an isolated emulator. Live database integration remains
unverified. Host routing and independent entries build; deployed worker
forwarding has not been exercised. No deployment has been requested.

This is an initial playable slice, not full reference parity. Optional paid
bonus-buy/chance modes are not implemented. Private reference probabilities
and any server-supplied tier initialization remain unverified. These checks do
not measure RTP, certify the entire catalogue or replace mathematical review.
