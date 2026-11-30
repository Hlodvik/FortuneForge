# Original special-effect sprites

This local art pack redraws the scoped non-character effects observed in the
REA-captured Agent Rage v20 reference into Nightwire's approved graphic
novel style: black ink contours, cel shading, halftone marks, cyan technology
and amber impacts. The actual supplied room mockup remains the game backdrop.

There are 22 active transparent PNG atlases containing 233 unique stills:
177 counterparts to native bitmap stills across 18 reference VFX families,
plus 56 original sampled stills for four continuously animated or procedural
sequences. The sampled drone, Hacker scan, human-Decoy trail and Laser removal
are our chosen bakes; the reference does not have those exact finite frame
counts. The inventory excludes dog and other character anatomy, branding,
background plates, letter deformation strips and skeletal mesh fragments.
This is scoped effect coverage, not every bitmap or animation in the game.

The native counterparts cover rocket thrust and shine, impact, EMP border,
inner strike, sparks and squiggles, Intel and Scatter/C4 smoke, chip flip and
upgrade glint, coin particles and orbit, Wild explosion and comic burst, and
cell/column win markers. The original human Wild symbol supplies Decoy's
character; no dog is present in this pack. Hacker uses our existing terminal
art with the new scan effect.

All product pixels were generated with OpenAI's built-in imagegen tool. Decoded
reference textures stayed in the analysis directory and are not imported,
packaged or copied into the product. [prompts-v1.json](prompts-v1.json) records
the full final authoring prompts and saved generator originals. Alpha cleanup
was performed with imagegen; read-only PNG inspection checked transparency,
dimensions and frame borders. No generated full-screen video is involved.

## Playback and review

The client [atlas registry](../../client/FortuneForge.Games.CipherProtocol.Client/src/effects/atlasRegistry.ts)
is the sole runtime owner of frame grids, explicit order, delays, blank rests,
repeated holds, layered passes, registration and masks. Frame playback and the
event queue use the same presentation plan, so board changes wait for the
relevant impacts rather than a fixed percentage of an arbitrary timeout.
Reference timings are authored source observations, not measured live timing.
The full rocket shine strip remains inspectable even though contact can end
its in-flight use early.

The production renderer targets the positions and Decoy copy edges supplied
by the server. Cosmetic frames do not generate or change outcomes, payouts,
bonus progress or wallet settlements. Missing legacy copy edges produce a
destination-only Decoy effect. Reduced motion uses static posters; skip and
unmount cancel playback cleanly.

Run the [art catalogue](../../samples/effects/README.md) to inspect every still
and loop, independently of rounds, funds or random outcomes. The catalogue
uses the production registry and frame player. The [local paid-flow host](../../README.md)
uses the same production game with isolated test funds. No public practice or
free-play mode is added. This work has not been deployed.

See [REA evidence and limits](../../REA.md) for capture scope and provenance.
