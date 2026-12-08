# REEL RICHES

An independently buildable game based on the **Amazing Catch Power Combo** recreation, using
captured Spine animation data, audio, interface fonts and supporting artwork from
`amazingCatchPowerCombo_JFTW_1_2_4_10`. This is the 6×4 Power Combo game, with a
6×6 Giant Reels feature. It is separate from the original 5×3 Amazing Catch.

The package owns its client screen, controller, inputs, controls, help,
animation, audio, API validation and recovery. Its server owns admission,
cryptographic outcome generation, awards, combined feature progression,
durable round intents, replay and settlement orchestration. It imports no
Fortune Forge host implementation or another game's implementation.

The backend uses the explicitly selected **`acpc-custom-v1`** probability model
and published-reference regular paytable. It does not claim to reproduce the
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
selects a different isolated storage file. Keep data files between restarts to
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

[Verification details](docs/VERIFICATION.md) distinguish unit checks, original
media integrity, renderer fixtures, observed local paid execution and the
compiled-release browser run. Final checks passed: 71 unit/integration tests,
33 native presentation cases and 10 compiled-release browser checks. The
release check reconciled four actual paid requests against isolated durable
funds, including lost-response recovery and a presentation reload without a
duplicate debit. Its random run awarded no bonuses; feature animation coverage
comes from the separate automated presentation fixtures.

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

## Original media and remaining boundaries

The media inventory contains 290 files, including 152 bitmap files, 25 Spine
assets with 163 authored animation clips, 57 original sound recordings and 22
font files. The manifest records source references, byte lengths and hashes;
the asset verifier checks the retained media and atlas dependencies.

The user-requested **REEL RICHES** wordmark keeps the lettering treatment and
three gems, with the ribbon, trademark and Power Combo plaque removed. This
explicit logo edit is saved in `client/public/branding/reel-riches-logo-v2.png`;
the original captured media, including the old logo, remains untouched under
`client/public/original/`. All other game artwork, animation and audio use the
captured originals except for the five explicitly requested fish replacements:
bass, red snapper, mahi, rainbow trout and queen triggerfish. Their transparent
artwork lives in `client/public/art/fish/`, and one canonical mapping supplies
moving reels, landed base/additive animations and paytable images/names. The
original native animation timelines are retained. The final artwork-edit prompts are recorded in root
`workhistory.md`. The two uncaptured original animated-logo sidecars remain
outside the required recreation scope.

The opening splash dims the background while keeping its cards and logo bright.
Responsive cabinet fitting reserves space for the measured control halos.
Moving reels use the original 160-pixel bitmap cells in continuously recycled
strips, with landed animations and collection flights presented separately.
Normal spins use the requested slower and shorter presentation profile;
fast-spin cadence retains its previous profile. These are presentation choices
and do not determine paid outcomes.

Gem collection uses the original colored gems, particle trails and chest clips.
Each color collects once per round even when several matching tokens appear;
ordinary piles grow after four collection rounds, from level 1 through level 4.
Activation then uses the authored level-5 trigger and level-6 active feature
animations around the feature intro and onboarding. Cosmetic pile progress is
stored per authenticated account scope; finishing a feature preserves inactive
piles. Cached progress cannot grant a feature, alter an outcome or award money.
Gem flights use a separate 1.0–1.3 second presentation duration in both reel
speed modes; explicit quick-stop and reduced-motion preferences remain available.

This package has not been connected to Fortune Forge catalogue/routing or its
production authentication, wallet and storage services; that integration was
postponed. Nothing has been deployed. A successful build, local paid round or
fixture run does not establish complete visual equivalence to a working vendor
session, the vendor's private math, or completion of other catalogue games.
