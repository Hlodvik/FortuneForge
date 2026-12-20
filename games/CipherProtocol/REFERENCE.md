# Reference study and implementation decisions

## Direct observations

Source: https://www.youtube.com/watch?v=XccB5tXd-hA&t=386s, 6:26–8:20.
The clip is the Trainwreckstv Agent Rage round. Timestamps below were checked
using paused playback and frame stepping in the authenticated browser.

- At 6:44 the Laser panel identifies J and 10 as removed for the rest of the
  bonus. This is lasting bonus progression, not a transient disappearance.
- At 6:49.37 two short rocket trails leave the Drone's upper gadget bay. The
  Drone is a bay-mounted activation; it does not tour the board.
- At 6:49.87 the two projectiles impact cells on reels two and five. At
  6:50.37 those cells display Wilds. The other symbols stay in place and the
  gadget shutter closes. The spin counter remains nine during this effect.
- At 6:51.37 the next Laser announcement begins; at 6:51.87 it identifies Q
  as removed for the rest of the bonus. Gadget effects have distinct beats.
- At 7:52.37 an electric outline marks reel three while it becomes Wild.
  At 7:52.87 the column has completed its Wild transformation. Decoy then
  begins copying the established Wilds sideways around 7:53.87.
- Around 7:59 an On Button displays +1 FS; the remaining count changes from
  two to three before the next result finishes.
- Around 8:04 affected symbols appear as multiple copies with a code effect.
  The winning-board highlight follows the transforms. The displayed bonus
  total reaches $7,500,000, then returns to the base presentation.

These are selected event observations, not a claim that every animation frame,
hidden game state or version-specific rule has been recovered.

## Publicly described and client-verified mechanics

The publisher identifies a five-reel, four-row, 1,024-ways game with a Gadget
Bar and a 15,000-times maximum: https://metagamingslots.com/.
Operator descriptions explain the gadgets and bonus:
https://stake.com/casino/games/metagaming-agent-rage and
https://stake.com/ja/casino/games/metagaming-agent-rage.
The public Engine Insights launch also exposed the actual v20 client and its
in-game help. REA capture, exact source digests and analysis limitations are
recorded in [REA.md](REA.md). This resolves several details the video alone
could not establish.

The [math reference audit](MATH-REFERENCE.md) compares all 30 published
paytable values, the declared 96.7% reference RTP, optional mode costs and
public odds against Nightwire. The paytable matches; Nightwire's outcome
probabilities remain provisional and its RTP has not been established.

- Intel can contain one, two or three units in a cell. An empty bay reveals
  a random gadget when charged; duplicate gadget types can occupy different
  bays. A used bay becomes hidden until a later reveal.
- Collected special symbols leave gaps. Surviving symbols fall and ordinary
  paying symbols refill them. Gadgets then resolve in type order: EMP, Drone,
  Hacker, Laser, Decoy, followed by one final win evaluation.
- Base charge resets; unspent charge carries between bonus spins.
- Upgrade Chips appear during free spins and promote a slot to Elite for the
  remaining bonus, including gadgets revealed there later.
- EMP makes a reel Wild; Elite affects two reels. Drone places two Wilds,
  or four when Elite. Hacker increases the reel's ways, described as two
  or three copies. Laser removes low symbols and bans them for the round,
  with two types for Elite. Decoy copies Wilds sideways, both sides for Elite.
- Laser can ban Cash and Radio after the royals; the top three paying symbols
  are protected. Five-reel all-Wild ways also receive a separate top-symbol
  award in addition to ordinary ways completed by those Wilds.
- Three/four/five scatters award eight/ten/twelve spins. Additional scatters
  can extend the bonus, with a described 30-spin limit.

## Provisional probability decisions and remaining scope

The reference's underlying outcome probabilities are not exposed by the client.
Some optional-mode distributions are published in its help, as recorded in
the math audit; those do not supply the complete backend model. The
following remain original provisional choices, rather than claims about its
private math:

- Paying and special-symbol weights are explicitly owned by the definition.
  Intel stack weights are 70/25/5 for one/two/three units. Gadget selection is
  uniform over the five types. Excess charge is discarded at three, and a bay
  activates at most once in a spin. These probabilities need math review.
- Drone chooses distinct eligible cells. EMP's second Elite reel is adjacent.
  Non-Elite Decoy chooses one direction per activation; Elite uses both.
  Copying uses a snapshot, with no recursion or wrapping at board edges.
- Hacker's two/three multiplicity affects ways, not a displayed global win
  multiplier. Paying refills cannot create new special entitlements in the
  same spin. Random choices are recorded for authoritative replay.
- A bonus scatter adds one spin. The total awarded-spin limit is 30. The
  bonus wager stays locked. The 15,000-times cumulative paid-round cap includes
  the triggering cash win; it ends the feature without crediting that win twice.
- Symbol sampling uses the provisional original weights above. Server-owned
  payout evaluation implements the published paytable and visible ways rules;
  reference hit frequencies and RTP have not been reproduced. Random outcomes
  remain replayable, without bonus forcing or boosted local odds.

The math audit identified a v1 Laser gap. Math v2 now removes all selected
types together, compacts survivors downward in stable order and refills at
the top before later gadgets resolve. Existing v1 rounds retain their
original replacement-in-place behavior and exact replay; new cash rounds
adopt v2 at admission. Laser-ban carry into a triggered bonus remains an open
reference question and has not been changed.

The first slice implements the five gadgets and normal free-spin lifecycle.
Optional paid purchase/chance modes are not implemented. The reference client
receives spin counts and gadget/Elite state from its server; any additional
Normal/Super/Epic initialization remains unverified and is not invented here.

## Visual specification

The user's approved mockups define the room, visible human operative, left-hand
monitors, amber-and-cyan cabinet and compact bottom controls. The upper
garage compartments were replaced on 2026-12-17 with original encrypted
mission terminals: clipped screen bezels, three cipher keys, projected gadget
identity, a digital deployment pulse and re-keying. The original room and
symbol art remain the implementation reference.
Symbols keep the reference's subjects: card ranks, cash, radio, grenade, bomb,
device, human Wild, scatter button, Intel dossier and upgrade chip. All artwork
is original in the selected graphic novel style. A floating Drone is an event
effect, not a permanently printed element in the background.

These choices require mathematical review before any production release.
