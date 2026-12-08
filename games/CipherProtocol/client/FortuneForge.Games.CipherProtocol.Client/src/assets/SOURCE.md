# Nightwire original artwork

## Balaclava Wild and Decoy, 2026-12-07

The standalone `symbols/wild-masked-v2.png` and
`gadgets/decoy-masked-v2.png` replace the original unmasked portraits for those
two subjects. They depict a distinct anonymous spy in a classic loose-knit
black balaclava, with two separate circular eye openings and thin flat stitching.
The nose, mouth and chin are fully covered. A short natural neck with small
fabric folds tucks into plain crew-neck clothing. The Wild keeps its cyan medal and label; the
Decoy keeps the red hologram, cyan projector and amber accents. Both are
original transparent PNGs generated with the built-in imagegen tool.

The exact final prompts are retained in
[`art/characters/masked-spy-v2.json`](../../../../art/characters/masked-spy-v2.json).
The original atlases remain unchanged for the other symbols and gadgets.
`SymbolSprite` owns the Wild replacement across all reel and motion glyphs;
`GadgetBay` selects the Decoy replacement by gadget kind in any garage.

Created with the built-in imagegen tool for this local implementation. The
defining art reference was the user's selected graphic novel concept, generated
in this chat. No Agent Rage artwork or video frames are shipped.

Prompt set:

- `symbols.png`: square four-by-four sprite atlas, adult spy graphic novel,
  bold ink contours and cel shading, cyan/amber highlights, clear cell gutters.
  Row-major: green 10, blue J, magenta Q, gold K, red A, cash, radio, grenade,
  fictional charge, encrypted device, original human Wild, red Scatter button,
  Intel dossier, upgrade Chip, then two empty cells.
- `gadgets.png`: two-column, three-row sprite atlas in the same style.
  Row-major: EMP canister, bay-mounted Drone, Hacker decoder, Laser,
  holographic human Decoy, then one empty cell.
- `backdrop.png`: static operations room and the original human operative at
  the far right; clean dark space for the actual reel board. No printed reels,
  symbols, floating drone, wager, controls or numbers are embedded in this plate.

The grenade replaces the first draft's goggles so the paying-symbol subjects
match the reference. It was edited in the original atlas with imagegen,
preserving the grid and the other symbols.

The user's approved room and assembled-board mockups define the composition:
visible operative on the right, monitors on the left, a large amber-and-cyan
cabinet with a separate five-bay unit, and compact bottom controls. The room
plate is the same original image as the approved blank-room mockup. The board,
gadget bays, controls and event effects remain live layers over it.

The background is never passed through a video generator. Animation uses the
game's static art and server-provided positions and before/after boards.

The original transparent special-effect atlases are documented in
[the effect authoring guide](../../../../art/effects/README.md), with the full
built-in imagegen prompt set and native-versus-sampled coverage. Their playback
is owned by the production effect registry and frame player; the art catalogue
can display every still without running gameplay. No decoded reference atlas
pixels are shipped in these PNGs.

At the user's subsequent request, cabinet audio now uses the 45 complete
Ogg/Vorbis files recovered unchanged from the retained REA Agent Rage v20
capture. They live in `audio/reference-v20/`, preserving the source folders.
The recorded-audio registry owns their local imports and cue bindings. No
remote hotlinks or recorded demo session parameters are used at runtime.

The redesign pack under `output/cipher-protocol/reference-audio-20261129/`
contains the unchanged OGGs, 16-bit PCM WAV copies, hashes, durations and cue
roles. All 45 files match their retained body digests and decode fully. The
two music responses had HTTP 206 status but contain complete Ogg streams.
There are no audio-sprite segments: each cue uses its own file from offset 0.
The earlier procedural sound bank remains an explicit alternative rather
than the default. The art catalogue can audition the configured cues.
