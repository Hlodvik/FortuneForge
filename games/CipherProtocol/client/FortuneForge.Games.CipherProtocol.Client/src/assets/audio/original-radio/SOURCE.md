# Original Nightwire field-radio speech

These three lines are original generated voice assets, separate from the 45
captured Agent Rage recordings in `reference-v20`. No reference voice recording
was supplied, cloned or used as a voice identity.

Generated 2026-11-30 through Fal, endpoint `elevenlabs/tts/eleven-v4`, stock
voice `George`, stability 0.75, similarity boost 0.75, seed 30112026, English,
MP3 44.1 kHz / 128 kbps with returned character timestamps. The submitted text:

```
[calm] Excellent.

[confident] Package secured.

[confident] Mission success.
```

One 4.049-second output preserves voice continuity. Timestamp-based source
cuts are 0.04–1.00, 1.08–2.50 and 2.60–4.049 seconds. Local processing applies
a 257-tap Hamming-windowed 350–3200 Hz bandpass, mild tanh saturation,
speech peak normalization, very low static and original brief transmission
click/squelch at each end, 45 ms padding and 6 ms edge fades. Deliveries are
mono 44.1 kHz Ogg/Vorbis, decoded and checked for duration and peak clipping.
They remain within the shared 1,600 ms visual presentation window.

| Clip | Decoded duration | SHA-256 |
|---|---:|---|
| excellent.ogg | 1,050 ms | d76386dd122a48349f81b0c86f0fa8d611259bfcfe97b2ea1820d893ee6fcff5 |
| secured.ogg | 1,510 ms | d2123f2bd4ad64fd8c44d94ee38291a5e2c23a68246093ddef6b4d8aa46c7e92 |
| success.ogg | 1,539 ms | 5a788c128c7718c5cb787a60f55be500955abd7a5ae16d427891877c89c8698e |

The lines are cosmetic reactions to authoritative settled results at 5×, 25×
and 100× the wager, highest tier only. They do not affect game math or awards.
The existing game audio context owns playback, mute and cancellation.
