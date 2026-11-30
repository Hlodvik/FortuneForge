# REA reference investigation

Investigated on 2026-11-29 using REA 6.10.1 and an isolated Node 22.23.4 runtime.
The reference was reached through Engine Insights' public Agent Rage launch:
https://studio.engine.io/insights/games/meta-gaming/agent-rage

## Evidence retained locally

- Browser scenario evidence: `ev_98ce20645ea72f1ba545d868938a4c376b1249f4442eeba624d1f12d71724393`.
- Capture bundle: `C:/Users/Lctiv/.codex/analysis/cipher-protocol-reference-20261129/reference-capture.json`.
- Captured client: Agent Rage, public browser build `v20`.
- Retained HTML SHA-256: `6b34be03fb262d2e7294ef609a45da1166ec1778033c80e146ba03894be420a0`.
- Exact inline main script SHA-256: `fcc6ef91c7d8b870add9d8c79960b26e9b7226c4f0df6b26a495f07270920e95`.
- Inline bytes were derived from the retained HTML with a byte-offset manifest;
  this is not the original developer source tree.
- REA script export evidence: `ev_53a05fdeca41c03c949adbec1c0c12d8d8a9e6c3db9596401f7ae35d49f34251`.

## Findings used for implementation

The captured client uses a Pixi canvas/ticker, Spine animation states and
separate authored textures and animation resources. Its gadget presentations
are ordered events: reveal/charge/fire; EMP strike/vanish/reveal; Drone
missile/vanish/bloom; Decoy vanish/slide; Laser zap/tumble. The code awaits
animation stages before proceeding. These are static code observations, not
measured playback durations.

Its in-game help confirms random gadget reveals, stacked Intel, collection and
gravity refills, gadget-type resolution order, persistent bonus charge and Elite
slots, and a broader Laser ban than the first implementation used. The feature
entry handler consumes server-provided spin counts and bar state; it does not
establish private tier probabilities or initialization.

Nightwire applies these behaviors through its own server events and
original artwork. Its current renderer uses React, SVG and CSS; it does not
ship the reference's code, textures, characters or Spine assets.

## Limits

The first browser capture reached selected event-allocation limits, so later asset
and network coverage in that capture is incomplete. The retained inline script was recovered
with its exact digest despite those omissions. Whole-bundle semantic analysis
reached REA's 150-second per-source deadline; partial evidence was retained
under `ev_a038fe71d24a3341579d88f7a249deb31515f99ab86d9c909d542f990345a9b3`.
Its completed parse covered 515,523 AST nodes with no parse failures; semantic
coverage remains incomplete. The partial evidence was read through REA rather
than repeating the unchanged analysis.
Focused analysis succeeded for an exact 12,609-byte contiguous workflow
excerpt (4512 AST nodes, no parse failures). Its evidence ID is
`ev_e9d6aad6b2cca594114a1fb97de8287d572a897936b32470d50488fb88df49bc`;
SHA-256 `57cfcf6c50ef2b478092cfc70e0d996e8e5bf0621f08a7cdcd03d81a255c4241`.
The excerpt omits external globals and custom broadcast semantics; 3590 semantic
unknowns remain. The behavior findings above combine manual inspection of the
REA-captured source with bounded static parsing; they are not automatic proof
of every runtime path. Client help and code cannot establish undisclosed server
RNG or reel distributions, or independently verify RTP.

## VFX supplement

A fresh normal public-client load through the same official launcher retained
204 network transactions and 816 network events with zero dropped events:
`ev_27d9b09689af8e5a360b2e970cccbf811308f310fa438cac8e53fdffffa4b429`.
The owned headless Chrome process was terminated after capture. This scenario
loaded the public reference and waited; it did not click, spin or log in.
The supplemental bundle is
`C:/Users/Lctiv/.codex/analysis/cipher-protocol-reference-20261129/missing-textures-capture-v2.json`.

All 15 declared KTX2 atlas pages are now decoded for analysis only, including
the three pages omitted from the first capture. The atlas digest matches both
captures: `3a59bbb2ba6b0cdc36636f2c9b8bb8a65176696c5b9e44aeea3307b522faf1c0`.
The frozen scoped inventory contains 177 distinct native bitmap stills in 18
VFX families. Frame names, dimensions, decoded reference contact sheets,
authored timing tracks and source receipts are retained in
`C:/Users/Lctiv/.codex/analysis/cipher-protocol-reference-20261129/vfx-reference-v1/vfx-inventory-frozen-v2.json`.

The inventory covers rocket thrust/impact/shine, EMP column outline/arcs and
small actor sparks/squiggles, win column/cell highlights, chip flip/glints/
particles/orbit, Intel collection smoke, scatter/C4 smoke, Wild explosion/
comic burst, and Laser actor zap. It excludes dog and character imagery,
brand marks, backgrounds, skeletal mesh components, letter deformation strips
and UI plates; it is not a count of every bitmap in the reference atlas.

Four additional sequences use continuous skeletal or procedural motion:
Drone actor, Hacker split, Laser removal and Decoy copy. Their original
counterparts are sampled into 56 original stills across four sheets. Those
counts are our presentation sampling choices, not native reference frame
counts or evidence of exact motion reproduction. The native counterparts and
sampled sheets use original graphic-novel artwork. Reference textures, client
code, characters and Spine assets are not shipped in the game.

Static event tracing places Wild explosion/burst on winning-Wild celebration,
not transformation or bonus arrival. A later caller trace refined the Intel
binding: normal Intel throws begin after a 150 ms lead without first invoking
the Intel win-smoke clip. Chip collection does invoke its source win/glint
presentation, waits 90 + 1,000 ms, then throws. Receiving-bay flash and jolt
are separate. Scatter smoke accompanies the symbol win before bonus
entry and is also reused by C4 wins. Laser board removal uses tinted yellow/
orange glow and an additive white flash; the blue column/cell outlines are
winning-way markers, not the destructive Laser effect.

These findings combine actual decoded pixels with inert inspection of retained
animation JSON and client code. Authored times are base timings, not measured
bonus playback; speed modes may scale them. Zero dropped events does not mean
every selected response body was available. REA retains Playwright response
API bytes, which are not guaranteed to be the original transaction's wire
bytes, and does not expose request initiator stacks. The first capture's
allocation omissions and static-analysis limits above remain applicable to
that evidence. This supplement does not establish private RNG, probabilities,
reel distributions, verified RTP or complete runtime behavior.

## Cabinet sequence and audio pass

The same retained v20 main script and animation JSON were traced further for
the cabinet presentation. These are consumed-source constants, not newly
measured video timing. The door is one masked textured plate: charge/3 travel,
260 ms cubic-out opening and 380 ms quadratic-in closing. Each Intel page is
thrown independently after a 150 ms lead, with 240 ms flight and 90 ms gaps;
the receiving door advances on page arrival, holds open during activation,
then retains its gadget until the closing plate covers it. Elite promotion
has a stepped plating pass, heat trail, flash and short jolt. Whole-symbol
envelopes were distinguished from child-bone transforms before adapting them
to our original single-image symbol art.

Ordinary paid-way text is the awarded amount plus `1 WAY`/`N WAYS`, placed near
the paid cells and thrown for 1,120 ms. Groups start 200 ms apart for up to
three groups, otherwise 100 ms. Other symbols dim to 119/255 over 180 ms;
winning symbol clips run for roughly one second. Ordinary wins below 15 times
the wager do not invoke the central big-win counter.

The consumed counter tiers are BIG at 15 times, MEGA at 50, EPIC at 100 and
MAX at 15,000. The actual counters run for 5 / 7.5 / 10 / 10 seconds, with
linear integer-cent interpolation; generic declared presentation durations
of 6 / 20 / 26 / 32 seconds are not their counter lengths. Completed automatic
tiers hold for 1,400 ms and fade for 950 ms. EPIC (without autoplay) and MAX
await Continue. The ordinary bonus total uses a 350 ms lead and 1,900 ms
cubic-out count; a previously shown MAX suppresses that second total panel.

The retained sound controller maps distinct cues to shutter direction, each
paper launch/arrival, gadget reveal, chip land and upgrade, Drone rotors,
rocket launch/contact, EMP, code rain, Laser, symbol split, tumble and each
paid-way label. Big wins start the count loop with a delayed win-music layer,
distinct tier stings and a once-only end. Background layers switch between
base and bonus, crossfade over 600 ms and duck during a win over 250 ms.
The initial pass implemented original layered Web Audio foley and background
beds for those roles. The user subsequently requested the actual recordings:
all 45 independent Ogg/Vorbis files were recovered unchanged from the retained
supplemental capture (4,894,631 bytes total), verified against the retained
body digests, and decoded fully. The local recorded-audio bank now replaces
the procedural default. The redesign pack contains originals, PCM WAV copies,
durations, loop roles and cue bindings. No audio sprite offset table is needed;
the five looping assets use their complete file bounds. The OGGs are retained
API response bytes, with the same wire-byte attribution limits noted above.

All animation counters end at server-supplied integer cents. Cosmetic bay
reconstruction now has an optional authoritative `beforeGadgets` snapshot so
recovery after a settled lost reply does not infer the wrong clamped charge.
Legacy replies without that snapshot remain readable; missing prior state is
not treated as permission to invent intermediate charge or extra awards.

## Reel movement correction

The retained main script was inspected again for the normal `tight` reel
profile, rather than treating the previous per-cell shake as a spin. The
relevant strip state machine is at character offsets 2,784,380–2,793,550,
the board orchestration near 2,794,350–2,796,700, and profile constants near
2,801,950–2,803,740 in the exact main script identified above.

Its pitch is 150 source pixels: 140 for a symbol and 10 for the row gap.
Continuous downward travel takes 37 ms per pitch. Column starts and target
stop gates are staggered by 50 ms; this is not the final landing interval.
The 320 ms windup lifts the column by one quarter of a pitch over roughly
213.33 ms, holds for 30.48 ms, then releases over 76.19 ms. Scrolling starts
at that release, roughly 243.81 ms after each column starts.

Normal padding accumulates across columns: 5, 10, 15, 20 and 25 rows. The
server target is spliced into the moving strip with its padded six-row
segment. Travel into the landing dip is linear; the dip is 0.9 pitch and
returns over 180 ms with the source back-out curve (overshoot 2.2). For an
early reply, ideal source calculations place first contact around 742–779 ms
and last contact around 1,682–1,719 ms, before each return. These are static
profile bounds with frame and phase uncertainty, not measured video timings.

The optional spinning-texture lookup falls back to ordinary symbol art.
The retained assets do not demonstrate a separate blur bank, and target
symbols are marked sharp. A prominent whole-board blur is not supported by
that evidence.

Nightwire adapts this normal motion to the cabinet's rendered row pitch.
Only the first authoritative `reels-settled` snapshot supplies landing
symbols; the final post-gadget board is not substituted for it. Scrolling
fillers are presentation-only, and neither network waiting nor a visual
hurry can choose an outcome. The garage unit also omits the decorative gold
frame rails that previously crossed its doors.

## Math reference audit

The retained evidence was reused for a focused paytable, feature and
probability review. REA's new summary projection is
`ev_cf22fe393f262303163f0847662e8d546bdba2744cca66d8d20286d8fe6ceaf8`,
from the existing partial main-analysis Evidence named above. It does not
rerun or complete that analysis. Source inspection confirms that all 30
published paytable values match Nightwire and that help declares reference
RTP of 96.7%. Nightwire's outcome model is still provisional; no
measured or certified return follows from matching that table.

[MATH-REFERENCE.md](MATH-REFERENCE.md) records the exact mappings, source
offsets, optional-mode costs and public claims, server-event authority,
cosmetic-versus-paid randomness distinction and unresolved parameters. It
also records the confirmed local Laser gravity/refill gap. No remote rounds
were generated or replayed, and no paid rules or probabilities were changed.

The subsequently authorized math-v2 follow-up corrects that Laser gap using
the reference's union removal, stable downward compaction and top refill
helpers. The original v1 behavior remains available for already-admitted
rounds, active bonuses and replay. The math audit records the transition and
pre-change golden fixture. No unrecovered probability weights were copied
from cosmetic spinning code or claimed to reproduce the advertised RTP.
