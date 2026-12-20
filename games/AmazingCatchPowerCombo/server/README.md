# Amazing Catch Power Combo server

This package owns game admission, authoritative cryptographic draws, payouts,
feature progression, immutable round history, retry recovery and wallet
settlement orchestration. It imports no Fortune Forge host or other game code.
The host owns authentication, storage infrastructure, account locking and the
wallet ledger. There is no separate game wallet and no public free-play route.

## Integration

Import `createGameService` and `createGameHttpHandler` from `server/index.mjs`.
The service receives `{wallet, store}`. Its production random source is Node's
`crypto.randomInt`. The optional `rng` dependency is used exclusively by isolated
automated tests; the HTTP surface never accepts outcome or feature overrides.

The host store supplies:

- `withLock(accountId, callback)`: serialize the entire callback across all
  callers and service instances that share that account's game storage.
- `read(accountId)`: return the durable game snapshot or `undefined`.
- `write(accountId, state)`: atomically replace the durable game snapshot.

The store is already scoped to this game. Production storage must coordinate
across processes; an in-process mutex alone is insufficient for a multi-process
deployment. Preserve every operation and its original model identifier when
moving storage. Snapshots contain frozen settlement intents and historical
replies; do not truncate their operation map to implement a recent-history view.

The generic wallet supplies:

- `getBalance(accountId)`: return an integer balance in currency minor units.
- `settle({accountId, operationId, wagerMinor, winMinor, currency})`: atomically
  validate funds, debit the wager, credit the win and durably record the exact
  intent. Repeated identical intents return the original `{balanceMinor}`.
  Reuse with different intent terms must fail. `code: 'insufficient-funds'`
  means the wallet confirms that no effect occurred. Every other failure is
  treated as uncertain and remains pending for recovery.

The game writes its frozen outcome before asking the wallet to execute it.
Wallet confirmation and game completion are separate durable steps. A crash
between them retries the same wallet operation and cannot draw another outcome
or execute a second debit. The wallet must retain its idempotency records for at
least as long as the game retains the corresponding round.

Service calls are `getGame(identity)`, `play(identity, command)` and
`getRound(identity, requestId)`, with identity `{accountId, currency}`. The game
computes an opaque `accountScope` hash for browser recovery binding; this never
replaces host authentication. Persisted browser intents must retain that scope.

The HTTP handler receives `{service, authenticate, allowedOrigin}`.
`authenticate(request)` returns `{accountId, currency, csrfToken}` for an
authenticated host session, or `null`. The host sets its secure session cookie.
`allowedOrigin` is one exact trusted origin, including the development port.
POSTs require that origin and `X-CSRF-Token`. Bodies are bounded to 4096 bytes.
The handler returns `false` for routes outside this game's API.

- `GET /api/game`: current session, persisted bonus, last settled round,
  `pendingRequestId`, account scope and display configuration.
- `POST /api/rounds`: `{requestId, wagerMinor, expectedRevision, accountScope}`.
- `GET /api/rounds/:requestId`: the original frozen round; if settlement is
  pending, attempt completion using the original frozen intent.

Session and round responses are direct JSON objects, validated by
`shared/contract.mjs`. Errors use `{error, message, admitted, requestId?}`.
`admitted: false` confirms rejection of the submitted intent. Uncertain
persistence or wallet failures use `admitted: true`; recover the same identifier.
A recovery GET returning `404/not-found` confirms no admitted record exists.
Historical replies retain their original balances even when the current wallet
balance has subsequently changed. New requests are rejected while a prepared
operation remains unresolved. Revisions and triggering bonus wagers are locked
on the server.

## Frozen model acpc-custom-v2

The user authorized an independently implemented backend. This model does not
claim the provider's hidden reel weights, trigger probabilities or RTP.
Parameters are deeply frozen in `profile.mjs`. The owner approved replacing the
four named prizes with BIG 21.25×, HUGE 120× and GIANT 3,800×, and confirmed that
no existing local rounds require migration. The local host therefore defaults
to fresh isolated storage at `.local/platform-v2.json`; the v1 file is untouched.
There is no v1 compatibility dispatch. Future parameter changes still require a
new model identifier and a strategy for persisted features and frozen replies.
Replays within this profile never recalculate awards.

The ordinary cash denominations remain 1/2/3/4/5/7/10×. The v2 named values use
weights 5,424/2,397/79 in a 790,000-ticket money draw; ordinary cash weights are
355,500/189,600/110,600/59,250/35,550/19,750/11,850. This retains a 1% combined
named-prize frequency, 1/10,000 GIANT frequency per money draw and an uncapped
3.09× mean per money symbol. It does not establish unchanged RTP: variance,
cap clipping and bonus lifetime differ. Quarter multipliers settle by integer
numerator division, without rounding; every supported wager is a multiple of
20 minor units. See `../docs/PRIZE-TIER-REDISTRIBUTION.md` for the derivation.

The original captured help supplied ten initial Free Spins, three-spin
activation/retrigger extensions, and combinations of Giant Reels, Multi-Collect
and Cash Reel; those rules are unchanged. The retained client gets numeric
regular-symbol payouts from its unavailable server configuration response,
`gameResponse.combinations` (captured game.js character offset 1284418), rather
than a static captured paytable. The regular payouts here use the supplied
published reference values as an explicit choice of this custom profile.

Native symbol IDs are 1 wild, 2 collect, 3–12 regular, 20 Multi-Collect token,
21 Giant Reels token, 22 Cash Reel token and 30 money. The base area is 6×4,
4096 possible ways. Giant Reels expands subsequent bonus spins to 6×6, 46656
ways. Regular wins run three or more consecutive reels from reel one; wilds
substitute only for regular symbols. This model places wilds on reels 2–5,
never reel one, so one physical way has one natural symbol owner and cannot be
awarded twice through wild substitution. Only the longest contiguous matching
length is paid. Per-group integer awards are rounded down after multiplication.

Each cell is independently selected using the frozen weights. Base and ordinary
bonus spins allow at most one collector, on reel six. Multi-Collect permits
collectors on all reels and pays the sum of all visible money once per collector.
Cash Reel selects one reel uniformly from reels 2–5 and fills it with money for
each spin on which that feature was already active. Newly activated features
apply to the following bonus spin.

Visible base tokens have one 1/60 activation gate per spin; a successful gate
activates every distinct visible token feature and awards ten spins. During a
bonus, a 1/24 gate may activate one uniformly chosen visible inactive feature;
otherwise a 1/50 gate may retrigger one visible active feature. Either adds
three spins. Those probabilities, symbol weights, prize weights and the
5000× cap across the triggering paid round and its entire feature are explicit
choices of this model. Cap credit is allocated to regular groups in symbol
order, then collection; zero-credit groups are removed. A capped feature ends.
Sessions expose `rtp: null` and do not advertise an unverified return.

New rounds may include optional `presentation.excitement` cues with native
`type: 'BigWin'`, reel index 1–5, sequential sound level 1–5 and previously
landed winning cell pairs. These annotations are a custom deterministic
cosmetic projection, not the provider's unavailable excitement selection rule.
A credited regular group of at least 15× total wager marks its matching reels
from the third reel onwards. A credited collect award of at least 15× marks a
collector reel when at least 15× in money is visible on earlier reels. Positions
are merged by reel, deduplicated and sorted; sound levels follow sorted cue
order as in the captured native presenter. The projection consumes no random
draw and changes no paid result. Prepared and historical rounds retain their
original frozen reply, including replies created without this optional field.

## Verification

From the package directory:

```sh
node --test tests/server.test.mjs tests/server-http.test.mjs
```

These tests use the production evaluator and service with deterministic test
inputs and isolated wallet/store infrastructure. They cover ways, collection,
combined features, bonus progression, cap component allocation, concurrency,
stale requests, cross-account intent rejection, lost replies, ambiguous writes,
wallet recovery, file-store reconstruction, HTTP authentication, origin/CSRF
checks and bounded request bodies. They do not certify visual equivalence,
provider RTP, deployment, or host production integration.
