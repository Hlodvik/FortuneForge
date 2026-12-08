# Standalone verification

## Implementation ownership

The browser entry is `index.html` → `src/main.mjs`. It reaches the independently
written controller, `AmazingCatchApi`, native Pixi/Spine renderer and audio bank.
Every import is project-local or a declared npm dependency. No Fortune Forge
screen, game engine, transport, assets, wallet or package is imported.

The paid path is `/api/rounds` → `backend/server.mjs` → `RoundService` →
`resolveSpin` → persisted frozen operation → wallet settlement → persisted
progression and immutable reply. The actual local HTTP path was exercised with
cryptographic randomness: one 20-cent test-funds wager advanced the sequence once,
the balance reconciled, and GET replay returned the identical settled reply.

The model is `independent-weighted-v1`. Its private-reference probability model
is intentionally not reproduced; the server exposes no reference RTP claim.

## Checks completed

- `npm ci --workspaces=false`: standalone dependencies installed from this
  directory's own lockfile.
- `npm test`: 46 passing unit, engine, transport, persistence, media and audio
  tests, including ordinary reload of the last settled win.
- `npm run verify:assets`: 300 media files and all 28 atlas image pages verified
  against recorded byte lengths and SHA-256 digests. Zero vendor JavaScript
  files are published in the native media bank.
- `npm audit`: zero reported vulnerabilities in the pinned dependency tree.
- `npm run build`: production client built with separate application, Pixi and
  Spine chunks.
- `npm run test:browser`: three production-build cases, 19 actual engine/service
  rounds and 15 screenshots. No browser exceptions, unexpected console errors
  or missing assets, including context cleanup.

The desktop feature case verifies paid entry, 15 awarded spins, cash collection,
lure collection, queued 2× activation, final total and wallet reconciliation.
The phone case verifies a big win and wheel, the awarded wedge, hidden wheel
keypad, readable wallet placement, idle reel taps that submit no wager, and
busy taps that hurry without another wager or random draw. The recovery case
interrupts prepared settlement and drops a settled response: recovery reuses
the frozen terms and outcome, without duplicate debit or payout.

Deterministic inputs and API interception exist only in the automated test
runner. It calls the same round engine, service and wallet settlement path.
There is no public fixture, forced-result or alternate gameplay mode.

Local evidence is in `test-results/browser/report.json` and the adjacent PNGs.
Original capture identities and their limitations are documented separately in
[REA-EVIDENCE.md](REA-EVIDENCE.md).

## Reference fidelity

The native art, skeletal data and recordings were recovered through REA. Source
inspection supplied camera geometry, reel timing, animation names and sequence
bindings. The original remote client never passed startup error 43004, so exact
pixel, timing and interaction identity against its actual gameplay remains
unverified. Passing the independent implementation's tests does not establish
complete original-client parity.

## Host integration and deployment

The project is stored on `main` under `output/amazing-catch-standalone`.
`codex/amazing-catch-rea` preserves its checkpoint. No Fortune Forge catalogue
entry, game route, package registry or production wallet integration is added.
There is no deployed version; the running instance is loopback-only with
isolated local test funds.
