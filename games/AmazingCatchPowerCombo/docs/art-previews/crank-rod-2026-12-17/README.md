# Accepted cabinet and rod assembly

The latest wide V9 design was accepted and installed locally. The cabinet and
straight vertical rod were generated together using the original cabinet for
style and the user's fishing photograph for the assembly and crank reference.

- [Selected assembled preview](assembled-v9-selected.png)
- [Runtime cabinet and rod](../../../client/public/art/cabinet/reel-riches-cabinet-rod-v4.png)
- [Runtime moving crank](../../../client/public/art/cabinet/reel-riches-spin-crank-v3.png)
- [Authoritative source geometry](../../../client/src/config/cabinet-assembly.json)
- [Exact prompts and iteration status](../../CRANK-ROD-DESIGN-ITERATIONS-2026-12-17.json)

All raster generation and extraction used the built-in image_gen tool. The
accepted artwork was separated into a unified cabinet/rod clean plate and a
registered moving-crank layer. The source files were copied without scripted
pixel editing. Previous standalone, left-hand, single-knob and flat-green-grip
studies are superseded and excluded from the release whitelist.

The initial review used a 1,364-unit body and a 960×640 / 960×960 opening.
The current projection widens the glass to 1,080 units while preserving the
vertical spacing, rod and control proportions. The rod extends offscreen.

The right crank sends the normal Spin intent. Its cosmetic motion projects
horizontal-axle rotation from directly above: vertical foreshortening and
near/far grip occlusion, with no invented horizontal orbit. The lower console
has WAGER left, matching black FAST SPIN centrally and AUTOSPIN right.

Root observed the installed normal screen at 826×782 and 900×1100, and the
art-only crank wind at intermediate and resting poses with the expanded
960×960 opening. That artwork review sent no game API requests. No paid spin
was placed by the agent during this revision. It does not certify every bonus
frame or RTP. The selected-art package build and asset verification passed;
there was no deployment.
