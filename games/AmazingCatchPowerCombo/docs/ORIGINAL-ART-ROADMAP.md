# REEL RICHES — original-art replacement roadmap

The user accepted the latest wide V9 cabinet/rod assembly after “nvm” and
“its fine.” The selected original-art revision is installed locally. This is
not authorization to deploy, and broad gameplay/RTP checks remain paused.

## Accepted current presentation

- Tropical island lagoon with clear sky, no clouds or grass. Gentle shore wash,
  subtle palm sway and modest background dimming share one environment owner.
- Gem-free REEL RICHES wordmark centered above the reel at the top, without a banner
  or trademark.
- Unified teal/brass casting-reel cabinet, straight vertical rod and right-hand
  two-paddle crank. The installed assembly is
  `art/cabinet/reel-riches-cabinet-rod-v4.png`; the derived accepted grips are
  `art/cabinet/reel-riches-spin-crank-v3.png`. One
  `client/src/config/cabinet-assembly.json` owns projection and control geometry.
- The wider reel window uses 180-unit column spacing and 160-unit row spacing.
  The frame fits the available space above the four panels and reserves room
  for the right crank. The rod continues offscreen.
- The right crank triggers SPIN. Its upright paddles complete one 900 ms wind
  on spin/busy rise, with top-down front/back occlusion. It is not the earlier
  normal/fast lever or thin-arm prototype.
- Attached controls: WAGER left, black cabinet-matched FAST SPIN center,
  AUTOSPIN right. BIG / HUGE / GIANT and Catch Guide sit in one horizontal row
  below the console; the former left stack is removed.
- No pouches or creels are displayed, described in guide/help, or loaded as
  textures. Invisible collection clocks and header flight anchors preserve
  choreography without a replacement container.
- Original bass, red snapper, mahi, rainbow trout and queen triggerfish;
  gold/platinum/diamond material fish; fishing rod collector; starfish wild;
  A / K / Q / J / 10 ranks; and matching dimensional number artwork.
- Illustrated prize/guide frames and sculpted menus use the ivory/gold/teal
  lettering. Dynamic amounts display without currency signs.
- Approved existing **Bassa Island Game Loop** by Kevin MacLeod, with CC BY 4.0
  attribution. Original short effects replace captured audio; no music was
  generated.

## Completed implementation and scoped review

- [x] Original environment, symbols, title, interface, help copy and sound effects
  replace captured presentation assets in the active package.
- [x] Accepted assembled cabinet/rod and working control anchors installed;
  regular and expanded reel geometry retained.
- [x] Four-panel lower row, mirrored control positions and final crank roles
  installed. Earlier speed-crank prototypes are superseded.
- [x] All visible creels removed. `collection-clock.mjs` retains only invisible
  timing/state/events; unused `collection-sacks.mjs` and `speed-crank.mjs` were
  removed, and creel textures are absent from the active manifest.
- [x] Three-tier server model implemented: BIG 21.25×, HUGE 120×, GIANT 3,800×.
  The explicitly selected profile is `acpc-custom-v2`; focused server/HTTP
  checks passed 20/20, including exact quarter-multiplier settlement.
- [x] Prize contents measured inside padded internal bronze safe areas,
  including the maximum 1,062.50 / 6,000.00 / 190,000.00 values. Wager selection,
  sculpted dialogs, numeral style and portrait HUD clearance reviewed locally.
- [x] Selected-art asset register regenerated and package build/release
  verification passed after the final assembly changes.
- [x] The illustrated opening guide uses the reel artwork and the dimmed island
  scene. The old opening splash rig and its atlas are excluded from the build.
  Bonus introductions retain their own animations.
- [x] Final visual scope recorded without claiming full bonus or RTP coverage.

## Opening guide and local package evidence, 2026-12-19

The package build and selected-art release verification passed with 67
hash-matched static assets, 71 client files and 37 retained JSON/atlas metadata
files. The register resolves 75 bitmap IDs, 387 atlas regions and 45 audio IDs,
with zero unresolved replacements, zero loaded creel textures and zero captured
image/font/audio files. Build-input inspection found 37 package client source
files and seven package server source files, with no outside-package game
implementation inputs.

The guide explains left-to-right wins, the starfish wild, fishing rods,
prize fish, combined catch features, extra spins and the right-hand crank.
At 16 local viewport sizes from 320×480 to 1280×720, the guide content fit
inside the game area. All illustrations loaded. Continue was the only visible
button during startup and revealed the cabinet without starting a spin.
The review covered the local client and package build. It did not exercise
paid settlement, bonus outcomes or the production host.

## Cabinet review, 2026-12-17

The final actual game view was observed at 826×782 and 900×1100 with the accepted
assembly, lower row and control roles. An isolated art-only review captured the
crank at rest and mid-wind and checked the 6×6 opening. The final review reported
zero browser console errors. No API spin or autoplay request was placed by the
reviewer; the user's preceding isolated balance of 9,999.20 remained unchanged,
and the existing FAST preference stayed enabled.

Earlier normal-screen, menu, wager and maximum-value reviews provide their
specific UI evidence. They do not certify naturally triggered bonus sequences,
every animation frame, private provider probabilities or complete paid return.
Nothing was deployed.

## Rules and ownership boundaries

The Fishing Rod collects prize-fish amounts on the same server outcome under
the existing collector rule. Regular-symbol ways pays and authoritative feature
rules stay with the production implementation. The three-tier prize
redistribution is the separately authorized math change. The server owns
outcomes, awards, feature progression and settlement; client motion and hidden
collection clocks cannot grant a feature or change a payout.

The custom model does not claim the provider's private weights, trigger odds or
RTP. Sessions continue to expose `rtp: null`. The package remains local without
Fortune Forge production authentication, wallet/storage or routing integration.

## Asset record and design history

See [the asset register](ORIGINAL-ASSET-REGISTER.md) and its JSON counterpart for
active aliases, atlas regions, audio cues and retained source references.
Original pixels, interface drawing, effects and licensed music are distinguished
from captured animation keys, durations, curves, mesh/UV metadata and hidden
anchors. Retained choreography is not presented as newly authored motion.

Current image paths and hashes belong to
`client/src/config/original-art-assets.json`. Saved image-generation prompts are
recorded in
[ORIGINAL-ART-PROMPTS-2026-12-17.json](ORIGINAL-ART-PROMPTS-2026-12-17.json), with
the selected assembled reference retained under
`art-previews/crank-rod-2026-12-17/`.
Earlier files under `art-previews/` are design history, including rejected grass,
pouches, separate rods and speed-crank proposals; they are excluded from the
selected release and are not permission to restore those designs.
