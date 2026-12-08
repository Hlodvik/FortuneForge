# Amazing Catch standalone reconstruction

An independently written browser game using Amazing Catch's REA-recovered native
art, Spine animations and recordings. The client, transport, rules, round storage
and local test wallet live in this directory. No Fortune Forge implementation,
package, authentication, assets or build tools are imported.

The reference is Just For The Win's original five-reel Amazing Catch, build
`amazingCatch_JFTW_1_0_4_10`. The server uses an explicitly chosen independent
probability model, as requested; it does not claim the original private odds or
RTP. [REA evidence and limits](docs/REA-EVIDENCE.md) distinguish recovered
resources, static findings and observed runtime behavior.

## Run independently

Use Node.js 22.12 or newer and run these commands from this directory:

```sh
npm ci --workspaces=false
npm run dev
```

Open the loopback URL printed by the server, normally
<http://127.0.0.1:5188>. All interactive requests use the same server engine,
admission, persistence and settlement path. The supplied wallet adapter holds
isolated local test funds only. It cannot access real accounts or funds.

For the built application:

```sh
npm run build
node backend/server.mjs --production
```

The default isolated state is `.local/game-state.json`. `AC_PORT`,
`AC_STORE_PATH` and `AC_TEST_BALANCE_CENTS` configure the local infrastructure;
they do not change gameplay rules. The initial balance setting only applies to a
new local account. See [backend ownership and math](backend/README.md).

## Ownership and execution

`index.html` loads `src/main.mjs`, which owns controls, bets, autoplay and request
recovery. `src/renderer.mjs` owns the scene, reel motion, native animations and
feature presentation. `src/audio.mjs` owns playback. `src/api.mjs` sends intent
through an injectable fetch transport, validates the reply and saves the exact
operation before transmitting a wager. Cosmetic reel fillers cannot select an
outcome. The game can also recover an admitted pending operation after browser
storage was cleared.

`POST /api/rounds` reaches `backend/server.mjs`, then `RoundService` in
`backend/service.mjs`. The service authenticates account ownership, admits the
wager against persisted progression, calls `backend/engine.mjs` with server
cryptographic randomness, saves the frozen outcome, and settles through the
wallet port before committing progression and the historical reply. Retries
reuse the operation, outcome and settlement key. The shared contract is the
authoritative owner of game identifiers and wire-value sets.

The original vendor JavaScript is retained outside this project for analysis.
It is neither executed by this implementation nor included in its build.

## Verification

```sh
npm test
npm run verify:assets
npm run build
```

With Google Chrome installed, `npm run test:browser` builds the production client
and runs isolated automated presentation fixtures. Those fixtures call the same
round service and settlement path, with deterministic random inputs confined to
the test runner. There is no public forced-result mode or alternate gameplay
engine. Screenshots and a scoped report are written under `test-results/browser`.

The unit and transport tests cover paid settlement, concurrent retries, restarts,
lost replies, feature progression, capped awards, response validation and native
resource integrity. `verify:assets` checks the entire published file bank and
atlas closure. These checks establish their stated scopes; they do not certify
pixel identity with an original gameplay session that could not be loaded.

No Fortune Forge route or catalogue entry is added, and no deployment is made.
