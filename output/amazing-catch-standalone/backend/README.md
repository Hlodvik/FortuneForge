# Independent local backend

This backend owns outcomes, wager admission, feature progression, frozen rounds,
idempotent settlement and historical operation replies. It imports Node built-ins
and the standalone wire contract only. It imports no FortuneForge source, wallet,
database, host API or session implementation.

The server binds to `127.0.0.1:5188` only. `AC_PORT` changes the port. Its browser
session is an HttpOnly, SameSite=Strict loopback cookie; wager POSTs additionally
require the matching Origin and the session's `X-CSRF-Token`. Request bodies are
limited to 4 KiB. There is no endpoint for supplied outcomes, reel choices, RNG
seeds, feature grants or wallet edits.

`npm run dev` serves the application through Vite middleware. After `npm run build`,
`node backend/server.mjs --production` serves the built files and the same paid
engine and settlement flow. `AC_STORE_PATH` chooses the isolated JSON database;
the default is `.local/game-state.json`. `AC_TEST_BALANCE_CENTS` sets the initial
test funds for a newly created local account only (default 100000 cents). Changing
it never resets an existing account. These are test funds, not redeemable money.
There is no alternate demo game engine or public free-play route.

`RoundService` receives a wallet port. The supplied `LocalTestWallet` only manages
isolated test funds in the selected store. A future wallet adapter must provide
account initialization, balance reads, and an idempotent `settle(document, terms)`
keyed by `roundId`, returning the frozen settlement balance. Before settlement,
the round is saved with its outcome and operation terms. Retries use the saved
outcome; new operations are blocked until the pending one finishes. Settlement,
progression and the final reply commit atomically with the local test adapter.
New replies include optional `wayGroups` describing each regular-symbol way
award for presentation. These groups partition the existing award, including
sequential cap allocation; they add no award or random draw. Frozen historical
operations without that metadata keep their original replies.
An optional `excitement` hint is a deterministic presentation projection: regular
paid way groups plus credited way/cash awards of at least 15×, 30× or 60× select
levels 1, 2 or 3 on the last winning regular-symbol reel. This chosen visual
policy is not a claim about the reference's undisclosed anticipation odds. It
draws no randomness and changes no outcome, award, wager or feature state.
The JSON store serializes transactions, uses an exclusive writer lock, syncs its
temporary file and renames it atomically. Corrupt or incompatible state is rejected
instead of being silently discarded. Old operations retain their original reply.

## Chosen math, not a reproduction of private server math

The model version is `independent-weighted-v1`. Its paytable and random weights
are explicit in `engine.mjs`; `/api/session` returns the actual configured table,
model name and `rtp: null`. No reference RTP, measured return, certification or
equivalence of hidden odds is claimed.

Symbols are independently drawn per cell, with at most one special symbol per
column. The regular symbol weights for IDs 3–10 are 6, 8, 10, 12, 18, 18, 18, 18.
Base cash weight is 10; base scatter weight is 7 on columns 1, 3 and 5. Feature
cash weight is 15, lure weight 5 on those odd columns, and collector weight 10
on column 5. Remaining cells after that column's special use only regular/cash
weights. No cosmetic random drawing influences the engine.

Cash half-bet values are the shared reference-bank `CASH_UNITS`: 1, 2, 3, 4, 6,
8, 10, 12, 16, 20, 40, 100, 200, with chosen integer weights 400, 220, 120, 80,
50, 40, 30, 20, 15, 10, 8, 5, 2. They represent 0.5×–100×
the wager. A base round without a free-spin trigger has a 1/90 token chance;
the token attaches to a server-selected low-paying symbol (IDs 7–10). If no
such symbol is present, no token or wheel is awarded. Each attached token has
a 1/12 wheel chance. The wheel weights for 20×, 50×, 250×,
5000× are 90000, 9000, 990, 10. These are chosen parameters.

Regular symbols pay their highest matching length starting on the leftmost
column, for at least three adjacent columns; the matching row counts multiply
the number of ways. A cash chain across at least the first three columns pays
each contributing fish once, without multiplying it by ways. A collector on
column 5 in free spins instead collects every visible fish once. All these
awards use the current feature multiplier.

Three scatters on columns 1, 3, 5 award ten feature spins. Four collected lures
unlock each next tier (1×, 2×, 3×, 5×, 25×). Unlocks queue; when the active tier
finishes, the next unlocked tier activates with five spins. The bonus wager is
locked to its original paid wager. The 5000× cap includes the triggering paid
round and every feature spin. Reaching the cap ends the feature. Wheel triggers
are excluded during a feature and on its entry round.

Deterministic random sources and manually constructed boards appear only in
automated unit tests. Interactive play always uses `node:crypto.randomInt`.
