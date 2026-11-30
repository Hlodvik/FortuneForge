# Nightwire client

This package owns the actual graphic novel spy slot screen, controller, HTTP contract validation, pending-operation recovery, event presentation, effects, audio, help and assets.

The server sends each settled board and every ordered gadget transformation. The client selects no targets and calculates no paid outcome. Drone effects originate in their upper bay and use the server's exact cells; a single presentation queue gates board changes, win display and bonus continuation.

Spin and Space keep one next-spin intent while busy. They leave the current
presentation running; explicit win-panel controls finish or continue a win.
Queued input and automatic bonus continuation share one admission scheduler
using the latest session state. Failed requests and session or navigation
changes clear queued input, and manual recovery never implies another cash
wager.

`src/effects/atlasRegistry.ts` owns raster asset URLs, frame layouts, authored order and holds, staggered layers, opacity and content registration. `eventPresentation.ts` derives both queue boundaries and visual movement timings from those clips. Cancelled or reduced-motion presentations still commit the server events in order. The separate art-only catalogue under `../../samples/effects` uses the production player without gameplay or transport.

`npm run check`, `npm run build` and `npm test` run inside this package. The library release is `dist/cipher-protocol.js`, with `dist/cipher-protocol.css`. `npm run dev` opens the actual entry at `127.0.0.1`; a local authenticated host may inject neutral `window.cipherProtocolPorts` before loading `src/standalone.tsx`. With no authenticated transport/account the game remains disabled. There is no public demo or alternate gameplay engine.

Host ports are `account`, `authenticatedFetch`, optional `renderShell`, `paymentAlerts`, and `onSpinStateChange`. HTTP paths are owned here: `GET /api/games/cipher-protocol/state` and `POST /api/games/cipher-protocol/spins`. A failed or unverifiable paid reply retains the exact account-bound operation ID and wager for recovery.
