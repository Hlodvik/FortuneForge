# Prismfall

The existing Ocean Odyssey package now serves Prismfall. The route stays at
`/slots/ocean-odyssey`, with server ID `ocean-odyssey-v1` and round version
`prismfall-v4`. The worker preserves replay of v1 through v3. The host
supplies the signed-in account, authenticated HTTP
transport, navigation and wallet services. The package owns the screen, paid
request and recovery logic, rules view, animations, controls and art.
There is no audio or public demo route.

## Run and verify

From the repository root, build the neutral dependencies using the normal
workspace build, then run these checks.

```powershell
npm run build --workspace @fortuneforge/games-ocean-odyssey
npm test --workspace @fortuneforge/games-ocean-odyssey
npm run verify:slot-client-entries
npm run verify:slot-packages
```

Use the Fortune Forge Development host with its isolated Firestore emulator,
local account and test wallet. The selected backend must be built from
the corresponding Ocean Odyssey source. The client checks the version and
prepared-spin support before allowing play. Unchanged production pins do
not select a new backend build.

## Playing

Use the green button or Space to place a paid spin. Lightning shortens the
animation. Autoplay confirms a fixed spin count and bet before starting.
Stop with the center button. Hiding the tab also stops future wagers.
The information button shows the server paytable, both-way line rules and
wild respins. All 14 paths are active on each new spin. Select a multiplier
to trace its path. Seven Match 3 paths start at 0.5× and accept three or more
consecutive symbols from either edge. Seven Match 5 paths start at 5× and
require the whole line. Multiply the total bet by the symbol percentage and
then by the path multiplier. The sun and gas giant retain their saved symbol keys
`crown` and `orange` for round recovery.
New wagers use one-cent points. Saved operations use their original units
and line layouts, including the seven paths of v3.

The server settles the entire spin and all resulting respins together.
An interrupted reply keeps its original operation ID until the result is shown.
Existing Ocean Odyssey admissions and earned bonus rounds resolve through
their historical rules. Old presentation files are kept out of the browser
entry and the packaged client. See [the math proof](../../MATH.md) for
the original reel strips, exact return and hit frequency calculations.
