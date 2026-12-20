# REEL RICHES — island and assembled-cabinet review

The original island background and accepted wide V9 cabinet/vertical-rod
assembly are installed locally. Deployment is not authorized. This page is an
isolated artwork review, with no game controller, API or wager requests.

Open the actual game at <http://127.0.0.1:5194/client/index.html>.
Open the art review at
<http://127.0.0.1:5194/docs/art-previews/island-cabinet-v2/index.html>.

## Shared current renderers

The review and game share `client/src/environment.mjs` for landscape/portrait
framing, water/foam wash, palm sway and background dimming. There are no clouds
or grass. Old winter layers are absent from the active manifest. The review
supports pause and 160-frame scrubbing of the environment's 5⅓-second cycle.
The combined cabinet view starts with modest background dimming; background-only
inspection can show the undimmed art.

The shared package-owned cabinet renderer now uses
`art/cabinet/reel-riches-cabinet-rod-v4.png` and its derived two-paddle artwork,
`art/cabinet/reel-riches-spin-crank-v3.png`. These supersede this folder's earlier
`cabinet-controls-v3.png`. Geometry, projection and controls have one owner in
`client/src/config/cabinet-assembly.json`. The game and art viewer share the
same responsive sizing for the 1,080×640 and 1,080×960 reel openings. The rod
extends beyond the viewport.

The right crank is SPIN; the attached deck has WAGER left, FAST SPIN center and
AUTOSPIN right. The review's **Wind crank** action runs the art-only 900 ms wind,
with upright paddles and front/back occlusion. It does not submit a spin or
toggle the speed preference. Regular/expanded selectors display blank 6×4 and
6×6 clearance studies, not outcomes. Sample amounts have no currency signs.

The actual game also has a four-panel BIG / HUGE / GIANT / Catch Guide row below
the console. This isolated page does not reproduce the complete game HUD or
feature lifecycle. Pouches/creels are removed from the game and its guide/help;
no creel textures are loaded. Invisible clocks retain collection choreography.

## Sources, history and evidence limits

`installed-environment-sources.json` records the selected environment prompts,
dimensions and hashes. Current runtime image identities belong to
`client/src/config/original-art-assets.json`; the accepted assembled reference
is retained under `../crank-rod-2026-12-17/`.

`artwork-sources.json` and `cabinet-controls-v3-sources.json` describe earlier
concepts. This folder's `background.png`, `grass.png`, `cabinet.png` and
`cabinet-controls-v3.png` are superseded source history, not the installed art.
Earlier lever/speed-crank proposals and separate rods were also superseded.

The final actual-game review covered 826×782 and 900×1100, with no console
errors; separate art-only captures show crank rest/mid-wind and the 6×6 opening.
The selected-art build and release verification passed. These checks establish
their stated presentation and packaging scope, not complete feature coverage,
settlement verification, provider RTP equivalence or a production deployment.
See the [current roadmap](../../ORIGINAL-ART-ROADMAP.md) and
[asset register](../../ORIGINAL-ASSET-REGISTER.md) for the full scope.
