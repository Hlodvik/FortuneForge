# Amazing Catch REA evidence

This standalone reconstruction uses observations of the original **Amazing
Catch**, Just For The Win's five-reel game, and its captured browser resources.
It does not use Fortune Forge game code, components, outcomes or assets. Native
media were recovered from the publicly delivered build
`amazingCatch_JFTW_1_0_4_10`. The implementation is independently written; the
captured vendor JavaScript is retained for analysis outside this artifact.

The publisher's [game description](https://www.justforthewin.com/amazing-catch)
identifies the intended game. Public rules establish visible mechanics, not
private reel strips, random distributions or the original server implementation.

## What was observed

The first direct launcher capture and the subsequent location retry returned
HTTP 403 protection pages. They did not load the game. A later public launch
loaded the Amazing Catch document, configuration and game client from
`mobile29.gameassists.co.uk` and `contentioa.gcontent.eu`. Its demo login API
returned error **43004**. Original gameplay playback was not observed: there is
no successful original spin, wheel result, collector sequence or bonus progression
recording to use as a runtime comparison.

The game client script was delivered as a blob-backed browser script. Its
retained body is **2,761,976 bytes**, SHA-256
`6a7b299837adceb234caee4a09cbfe05a3d0be54baf127daaf912ad07f945547`.
REA exported those already captured bytes for static inspection; the export
did not fetch or execute the game again.

REA's source analysis selected the game script and its captured `commons.js`,
and left nine other inventoried files outside analysis scope. Structure-only analysis was requested, so it did
not produce semantic IR or semantic traces. The selected script also exceeded
the member-mutation analysis limit of **524,288 alias states**. Graph coverage
is partial; dynamic relationships and unselected code remain unresolved. Static
code observations do not establish runtime execution or complete behavior.

## Retained evidence identities

Capture files remain under the local investigation directory
`C:/Users/Lctiv/.codex/analysis/amazing-catch-reference-20261202/`. They are not
needed to run this standalone project. The SHA-256 values below identify the
complete saved JSON files, not just the individual response bodies they contain.

| File | REA Evidence ID | Saved-file SHA-256 |
| --- | --- | --- |
| [initial-evidence.json](C:/Users/Lctiv/.codex/analysis/amazing-catch-reference-20261202/initial-evidence.json) | `ev_45712c3989f3839f15740d544fa336e23eebab90083ba8466d838f9d34f3d627` | `4da038563904c59567a4d4b22697ec51533dc3069f7597484cb8d2b563c38feb` |
| [retry-za-evidence.json](C:/Users/Lctiv/.codex/analysis/amazing-catch-reference-20261202/retry-za-evidence.json) | `ev_5a33be4dfd305e2e1ca7eb17a3ac730ec67d6076d294ffd35270fc43f71f3849` | `97fbcb74165f393d4e95da6a6f099c2c5ecb66b5fd598e431491a10edcea851c` |
| [fruity-evidence.json](C:/Users/Lctiv/.codex/analysis/amazing-catch-reference-20261202/fruity-evidence.json) | `ev_eeb472618237a6f943d084c9af9a4b73a3490cb18c2415647bb4f18966295def` | `5bd629b91bf246b56a493d5cb6a6009a06bc6f31802302032f5c1dcf9654b4f3` |
| [declared-art-evidence.json](C:/Users/Lctiv/.codex/analysis/amazing-catch-reference-20261202/declared-art-evidence.json) | `ev_9811b91595bd856a093ffb8b5610808321e328a65b5f6aadf6390899114048de` | `389d96876d52636385662a8da1f9175f862d8616ceca54dda276527b188baf35` |
| [declared-audio-evidence.json](C:/Users/Lctiv/.codex/analysis/amazing-catch-reference-20261202/declared-audio-evidence.json) | `ev_d9170a7d1dd4d46feb7601dcfac0d08b63422a3def842f91f24c10570115eb83` | `33ebd1c396f25fe665252dd7bc7436ad70926b17727c343d93c58e3fec5ef713` |
| [static-client-evidence.json](C:/Users/Lctiv/.codex/analysis/amazing-catch-reference-20261202/static-client-evidence.json) | `ev_92de7207cb852b664f6c10fe8661000a663d923f7999eab5cff4d6ff6c403434` | `e49301e0f17dc31b0c95f6bd2d3c559f752139d4f553483a14a57f7fec913758` |

The launch captures retain unavailable response bodies and unfinished requests;
their completeness is **incomplete**. The declared art and audio captures report
complete coverage of their selected bounded scenarios. Those later scenarios
requested the client's declared media URLs directly through the browser. They
do not demonstrate which media were displayed or played by the original UI.

Response-body hashes identify the bytes returned by Playwright's
`Response.body()` API. That API can use a follow-up load when the original
transaction's body is unavailable. These are retained API response bytes, with
no claim that every body is the original network wire representation. Event
receipt order also does not prove request causality or animation timing.

## Recovered inventory

`tools/unpack-resources.mjs` verifies retained response hashes, decodes embedded
media and preserves safe declared resource paths. It also joins the separately
declared wheel-frame skeleton, atlas and images to matching successful retained
responses. No network access is needed for extraction.

The combined art and launch evidence yielded **203 resource declarations in
11 groups**, **230 native files**, **28 Spine assets**, **28 atlas image pages**
and **201 named animations**. Every declared atlas page has matching retained
image bytes. Animation lengths are maximum authored keyframe times, not measured
playback durations. Image checks inspect headers; this tool does not fully decode
each image. This inventory covers the recovered declared high-quality resource
bank; it is not proof that every possible original game resource was recovered.

The source inventory and its capture links are saved separately as
`assets-native-v2/inventory.json` in the local investigation directory. These
counts describe recovered source resources, independently of the published
runtime bank below.

## Used presentation paths checked separately

A follow-up static audit checked original caller paths, rather than treating a
loaded media ID as an implemented effect. The following original uses were
confirmed in the retained game script identified above. Offsets are zero-based
UTF-16 character positions in that script, not byte offsets or playback times.

| Native family | Original use | Source positions |
| --- | --- | --- |
| `reelExcitementFront`, `reelExcitementBack` | Front/back anticipation layers | `1569558`, `2357156`, `2573600` |
| `winSymbolFrame` | Initial, micro and cycling winning-cell outlines | `2267314`, `2597158` |
| `fireworks` | Forty-frame, 8×5 texture; meter-unlock and spin-counter-reset bursts | `1439873`, `1655428`, `2379614`, `2532254`, `2574602` |
| `godRay` | Free-spin total presentation | `2501127`, `2536016`, `2539504` |
| `wheelAdWin` | Native wheel-activation title before transition to the wheel | `2556300`–`2558200` |
| `uiSpinButtonTracer` | Spin-control tracer configuration | `2019966` |

The fireworks factory defaults to 33 ms per frame (about 1,320 ms for all forty
frames); its unlock cluster uses ten bursts with up to 500 ms of authored delay.
The original win-frame cycle has an 800 ms delay. These are inert source facts,
not measurements of the remote game. Implementation and browser verification
are reported separately in [VERIFICATION.md](VERIFICATION.md).

## Published media and verification scope

`tools/publish-media.mjs` creates the standalone `public/media` bank. It contains
**300 media files, 25,641,418 bytes**, plus its generated manifest. The manifest
exposes **64 image IDs, 82 texture IDs, 28 Spine IDs and 71 sound IDs**. The sound
IDs resolve to **70 distinct original Ogg recordings**; two IDs share recording
bytes. Exact resource-group variants are preserved in `byGroup`. Flat ID lookup
selects later resource groups in the inventory, including high-quality symbol
images; this selection is explicit in the manifest.

Run from the standalone project directory:

```sh
npm run verify:assets
node --test tools/media.test.mjs
```

The asset verifier checks every published file's byte length and SHA-256, safe
path containment, physical file inventory, catalog ownership, all atlas page
references and skeleton animation inventories. It rejects unexpected code files,
symlinks, missing pages and corrupted media. These checks establish published
asset integrity and reference closure. They do not establish pixel-identical
layout, animation sequencing, sound mixing, original gameplay behavior or full
visual identity. Local reconstruction screenshots and tests must be evaluated
separately from unavailable original gameplay recordings.
