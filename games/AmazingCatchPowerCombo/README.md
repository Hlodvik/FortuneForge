# REEL RICHES

An independently buildable six-reel fishing game with an original island
environment, assembled teal/brass casting reel and vertical fishing rod,
collectible fish, symbols, interface and sound effects. The approved
Bassa Island Game Loop is licensed
with attribution. Captured animation timing and geometry are retained explicitly;
[the asset register](docs/ORIGINAL-ASSET-REGISTER.md) separates that choreography
from replacement artwork. The base board is 6×4, with a 6×6 Giant Reels feature.

The package owns its client screen, controller, inputs, controls, help,
animation, audio, API validation and recovery. Its server owns admission,
cryptographic outcome generation, awards, combined feature progression,
durable round intents, replay and settlement orchestration. It imports no
Fortune Forge host implementation or another game's implementation.

The backend uses the explicitly selected **`acpc-custom-v2`** probability model
and published-reference regular paytable. Named prizes are BIG 21.25×,
HUGE 120× and GIANT 3,800×. It does not claim to reproduce the
provider's private weights, trigger odds or RTP. Sessions expose `rtp: null`.
The anticipation annotations are a deterministic cosmetic policy derived from
settled outcomes. [Server documentation](server/README.md) describes the model
and neutral host ports.

## Run locally

Use Node.js 22.12 or newer. Run these commands from this package directory:

```sh
npm ci
npm run build
npm start
```

Open <http://127.0.0.1:5194>. `npm start` serves the compiled client and imports
the compiled server from `dist/`; rebuild after changing source. `npm run dev`
serves source through Vite and uses the source server instead.

The local host binds only to `127.0.0.1`. Its generic local platform supplies an
isolated account, test funds and atomic durable storage under `.local/`. The
same paid game admission, engine, progression and wallet settlement flow runs
locally. There is no public free-play route or alternate local game engine.
Local balances are test funds and do not access real accounts or funds.

The local host defaults to `POWER_COMBO_PORT=5194`; `POWER_COMBO_LOCAL_DATA`
selects a different isolated storage file. The current default is
`.local/platform-v2.json`; the earlier local data was not production history.
Keep current data files between restarts to
exercise persisted bonuses, pending operations and historical replay.

## Verify

```sh
npm test
npm run verify:assets
npm run build
npm run test:browser
```

The browser check requires a build first. It launches the installed Chrome at
`C:/Program Files/Google/Chrome/Application/chrome.exe`, serves the compiled
release on `127.0.0.1:5195`, and creates a separate isolated platform file for
each run. It uses production server randomness and simulates a held request,
a lost settlement confirmation and a presentation reload. It does not force
outcomes or change the engine. Reports and screenshots are written beneath
`test-results/browser/`; test wallet data remains under `.local/browser-tests/`.

[Verification details](docs/VERIFICATION.md) cover historical work. The current
package build and release verification passed with 67 hash-matched static assets,
71 client files, 37 retained JSON/atlas metadata files, 75 bitmap IDs, 387 atlas
regions and 45 audio IDs, with zero unresolved replacements or captured
image/font/audio files. Build-input inspection found 37 package client source
files and seven package server source files, with no outside-package game
implementation inputs. These counts describe packaging and source ownership.

The opening guide uses the game's reel symbols to explain matching, prize
collection and the three free-spin features. The controller stays paused behind
the guide until Continue reveals the cabinet. The opening guide, rotating
information panel and feature cards share the catch definitions in
`client/src/language.mjs`.

Focused server/HTTP, presentation geometry and local UI checks are documented
in the [roadmap](docs/ORIGINAL-ART-ROADMAP.md). The final assembled cabinet was
observed at 826×782 and 900×1100, including an art-only crank wind and expanded
6×6 opening, with no console errors. This final visual pass placed no API spin
or autoplay request. Broad gameplay/RTP checks remain paused; historical test
totals do not certify new code or complete feature coverage.

## Embed in a host

The source client export is `amazing-catch-power-combo/client`:

```js
import { mountPowerCombo } from 'amazing-catch-power-combo/client';

const game = await mountPowerCombo({
  element: document.querySelector('#power-combo'),
  transport: authenticatedTransport,
  assetBase: '/original',
  apiBase: '/api',
});

// When the host unmounts the game:
game.destroy();
```

`authenticatedTransport(url, init)` must return a Fetch-compatible response and
attach the host's authenticated session and current `X-CSRF-Token` to POSTs.
The source entry owns and imports the game's CSS; the consuming bundler must
process that import. When serving `dist/client`, use the generated HTML's asset
links, or include its matching generated stylesheet along with the client
bundle. `assetBase` points to the supplied `original/` media directory.

The built client and server exports are
`amazing-catch-power-combo/client-bundle` and
`amazing-catch-power-combo/server-bundle`. The source server exports
`createGameService` and `createGameHttpHandler`; the host injects its generic
wallet, durable store and authentication ports. See
[server/README.md](server/README.md) for their exact durability, idempotency,
trusted-origin and recovery requirements. Browser replies never authorize a
wallet change or bonus entitlement.

## Original art and retained choreography

The active presentation uses original island, assembled cabinet/rod, fish,
starfish, rank and number artwork; original interface/FX drawing; original
short sound effects; and the approved licensed background loop. Captured
bitmap, font and audio files remain on source disk as evidence but are excluded
from the release whitelist. In original-art mode the loader synthesizes atlas
pages instead of requesting those captured PNG pages.

Captured animation keys, durations, curves, mesh/UV geometry and hidden anchors
are retained to preserve motion. They are explicitly marked as retained source
data, not newly authored animation. The generated asset register records every
active bitmap alias, atlas region and audio cue and distinguishes source
resolution from observed feature coverage. Original English help replaces the
captured prose.

Current image paths and hashes have one owner in
`client/src/config/original-art-assets.json`; saved image-generation prompts are in
`docs/ORIGINAL-ART-PROMPTS-2026-12-17.json`. Rendering, controls and transient
state remain package-owned. Release copying and the asset register share the
same resolver, preventing unused captured media from entering the bundle.

The accepted wide V9 assembly is installed as
`art/cabinet/reel-riches-cabinet-rod-v4.png`, with its derived two-paddle crank
in `art/cabinet/reel-riches-spin-crank-v3.png`.
`client/src/config/cabinet-assembly.json` owns the shared projection, control
anchors and crank geometry. The 1,332-unit body frames a 1,080×640 opening
that expands to 1,080×960. The six columns have 180-unit spacing with the
original 160-unit symbol size. The rod extends beyond the viewport.

The right crank is SPIN. Its upright paddles make one 900 ms wind on spin/busy
rise, using top-down front/back occlusion. The attached deck has WAGER left,
FAST SPIN center and AUTOSPIN right. BIG / HUGE / GIANT and Catch Guide form one
horizontal row below it. Wager and prize values are dynamic and display without
currency signs. Background dimming, shore wash, palm sway and crank motion are
cosmetic; they do not determine outcomes.

There are no visible pouches or creels, and no creel textures are loaded. Hidden
collection clocks and cabinet-header anchors retain the established collection,
activation, retrigger and reset choreography without rendering a container.
Presentation progress is scoped to the authenticated account and cannot grant
a feature, change a payout or authorize a wallet operation. The rod collects
prize-fish amounts under the existing server collector rule; ordinary ways pays
retain their engine rules.

This package remains local and has not been connected to Fortune Forge
production authentication, wallet/storage or routing. Nothing in this art pass
authorizes deployment. A build, normal-game screenshot or source inventory does
not establish complete bonus-frame coverage or a complete paid-return analysis.
