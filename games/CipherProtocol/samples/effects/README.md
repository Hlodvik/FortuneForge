# Original effect asset review

Run from the repository root:

`node node_modules/vite/bin/vite.js --config games/CipherProtocol/samples/effects/vite.config.ts`

Open `http://127.0.0.1:5179`. This is an art catalogue: it has no wallet, API transport, rounds, random outcomes or bonus controls. It imports the production frame player and its sole metadata registry. Each registered atlas repeats its configured playback, including authored frame order, holds and staggered layers, offers a reduced-motion poster and exposes every populated frame in a static grid.

The sound panel auditions each configured cabinet cue through the production
sound engine. It starts only on an explicit button press; Stop all sounds
cancels current voices and pending starts. Auditions do not construct game
events or outcomes and do not trigger bonuses. The default sound bank now uses
the unchanged reference recordings recovered from REA, with local replaceable
asset bindings for the user's later audio redesign.
