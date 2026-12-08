# Verification record

This record concerns only `games/AmazingCatchPowerCombo`. It separates
implementation ownership, retained original resources, tested behavior and
host/deployment status. It does not certify every Fortune Forge game or claim
an exact match to unobserved vendor behavior.

## Implementation and release paths

The package-owned source client starts at `client/src/entry.mjs` and
`mountPowerCombo`. It imports its own controller, controls, scene, audio,
authenticated API adapter, response validation and styles. The browser sends
intent only. Server-owned outcomes determine displayed symbols, integer awards,
balances and feature progression.

The package-owned server starts at `server/index.mjs`, exposing
`createGameService` and `createGameHttpHandler`. HTTP rounds reach the game's
admission and account-scope checks, frozen engine model, durable intent write,
generic wallet settlement and persisted completion. Historical requests replay
their original frozen reply. An uncertain wallet or storage result remains
recoverable under its original request identifier.

`npm run build` builds the client into `dist/client/` and bundles the server into
`dist/server/power-combo.mjs`. `npm start` serves that compiled client and imports
that compiled server through the neutral loopback composition in `dev/`.
`npm run dev` is the separate source-development composition. The generic local
platform substitutes infrastructure and test funds only; both compositions run
the package's paid game implementation.

## Checks and their scope

| Check | Evidence and scope | Boundary |
| --- | --- | --- |
| Unit and integration tests | `npm test`: **71/71 passed** on 2026-12-07. Covers the authoritative engine, ways and collection, combined features, wager/revision admission, caps, durable wallet recovery, replay, account-scoped browser intents, controller recovery, autoplay, HTTP protections, native geometry, audio and gem-pile helpers. | Deterministic outcomes exist only in isolated automated tests. Passing tests is not a measurement of vendor RTP or a frame-for-frame visual comparison. |
| Original media verification | `npm run verify:assets` checks the manifest's retained bytes, resource references, image dimensions and Spine atlas closure. | Asset integrity establishes which media is present; it does not prove that every animation is presented correctly in every state. |
| Renderer fixtures | **33 native browser cases passed**, with real WebAudio, zero browser/audio errors, 25 stable state rebuilds (49 actors / 8 bindings), and zero actors after destruction. | These exercise scene behavior with isolated engine-derived fixtures, not paid admission, production random outcome selection or wallet settlement. |
| Observed local paid round | A REA capture on 2026-12-07 observed an actual $1.00 paid request, a $1.40 award and a resulting $10,000.40 isolated test balance. | This is one observed local paid execution path. It does not cover every feature, prove vendor equivalence, or substitute for the compiled-release browser check. |
| Compiled-release browser flow | **10/10 checks passed** for the final gem-corrected client and compiled server on port 5195, with production crypto randomness, isolated durable funds, actual UI input, screenshots and ledger reconciliation. | Four paid rounds occurred; no bonuses occurred naturally in this short run. Native feature coverage comes from the separate renderer fixtures. |

The compiled-release runner tests a held first POST with repeated busy input,
loss of a real settled response, recovery using the original request ID,
reload during presentation, preference persistence, original help imagery,
desktop/portrait layouts and paid autoplay stop limits. Earned bonus spins
continue through the production flow if naturally awarded. It does not force
bonuses or guarantee that every native feature branch appears during a short
random run. It records unexpected page, console, HTTP and resource failures
and reconciles every submitted intent against durable wallet operations.

The final renderer checks explicitly cover the entire three-color gem chain:
five native flyers per token with the matching particle textures; simultaneous
flights for multiple tokens/colors; one collection per color per round; twelve
ordinary growth rounds; authored levels 1 through 4, trigger level 5 before the
intro, and active level 6 after each feature's native onboarding. They check
the native `+3_spins` sound event, account-scoped saved progress, inactive-pile
preservation, unavailable storage, and the one-time level-0 tutorial using only
the supplied initial board. No initial tokens or paid outcomes are fabricated
to demonstrate that tutorial. The provider's original initial server setup
remains unverified.

The silent screen recording is retained outside the repository at
`C:/Users/Lctiv/.codex/analysis/amazing-catch-power-combo-reference-20261202/local-presentation-checks/gem-collection-to-feature.webm`.
It records an isolated automated presentation test, not a naturally awarded
bonus from the short production-randomness browser run.

Reports from that runner are written to
`test-results/browser/<run-id>/report.json`, with screenshots alongside them.
The report identifies the compiled artifacts by hash and retains the isolated
platform file path for settlement inspection. Rerun after relevant source or
build changes; an earlier report does not certify a later artifact.

The final compiled-release report is
`test-results/browser/2026-12-07T23-59-37-511Z-c319baa8/report.json`.
It records exactly four POSTs and four paid wallet operations: 80 minor units
debited, 106 won, and a final isolated balance of 1,000,026 from 1,000,000.
Same-ID recovery and presentation reload added no paid debit. All 57 original
recordings decoded successfully. There were zero unexpected page, HTTP, media
or external-origin failures; the single aborted confirmation was intentional.
The runner closed its context, browser and port-5195 host.

The tested client SHA-256 is
`aeaefd16ef09c279a0d79f09bfdf009892fd7bde3c159c9aa2fe4d930a73b9a7`;
the tested server SHA-256 is
`769c1dfcf1bcf31fe1014613b4b9f00a941089e945283eef3d9346b9a6ebf866`.
No runtime files were newer than the built artifact at final verification.
`dist/build-inputs.json` records resolved inputs and rejects game implementation
imports outside this package; this static boundary check supplements the
execution evidence and does not replace it.

The final REA compiled-route capture is retained outside the repository at
`C:/Users/Lctiv/.codex/analysis/amazing-catch-power-combo-reference-20261202/local-power-combo-gem-final-20261207-evidence.json`.
It observed 220 same-origin requests, all 2xx, zero failed transactions, and
termination of its owned browser process. The compiled preview remains local
at `http://127.0.0.1:5194/` with isolated test funds.

## Reference resources

Original resources were captured from
`amazingCatchPowerCombo_JFTW_1_2_4_10`. The package manifest is
`client/public/original/manifest.json`; source-integrity and presentation
references are under `reference/`.

The retained inventory comprises 290 files: 152 bitmap files, 25 Spine assets
containing 163 authored clips, 57 sound recordings and 22 font files, plus the
supporting JSON/atlas/configuration data counted by the manifest. Inventory
counts describe resources, not feature-coverage percentages.

The user expressly accepted the static original logo. The animated logo's
uncaptured `mainGame/logo_us/logo_us.atlas` and `.json` are excluded from the
recreation requirement; its original PNG remains. Other art and sound are
retained original resources rather than generated substitutes.

The local paid REA evidence is retained outside the repository at:

`C:/Users/Lctiv/.codex/analysis/amazing-catch-power-combo-reference-20261202/local-power-combo-paid-20261207-evidence.json`

That evidence is a development capture with its own limits; it is not the
compiled-release browser report.

## Math and presentation boundaries

The frozen backend profile is `acpc-custom-v1`, as authorized by the user.
Original English help supplies the money denominations and published feature
rules. Regular-symbol payouts use the selected published reference paytable.
Symbol probabilities, money-prize weights, activation/retrigger probabilities
and cap policy are explicitly selected by this backend. The vendor's private
model and RTP were not recovered or verified; sessions expose `rtp: null`.

Optional `presentation.excitement` cues are a pure projection of already
computed credited awards. They use the original native presentation roles but
do not reproduce an independently verified vendor cue-selection policy. They
consume no random draw, alter no payout and do not rewrite historical replies.

Captured original resources and source-guided implementation support fidelity
work, but no successfully running vendor session has been used for a complete
side-by-side comparison of all transitions, timings, audio and feature states.
The static-logo exception and custom backend model remain explicit boundaries.

## Host integration and deployment

The local package is independently buildable and runs with neutral host ports.
Fortune Forge catalogue/routing integration and production host-port execution
remain unimplemented because the user postponed that work. No deployment has
been requested or performed. Local test accounts and funds do not establish a
production release, and this record makes no completion claim for other games.
