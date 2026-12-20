"""Author the game's short non-musical effects; background music is licensed separately."""
from pathlib import Path
import hashlib
import json
import math
import random
import struct
import wave

RATE = 44100
ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / 'client/public/audio/original'
DURATIONS = {'click': .085, 'reel': .48, 'stop': .17, 'land': .28,
             'collect': .58, 'feature': .95, 'win': .82, 'count': .36}

def render(kind, duration):
    rng = random.Random(20261217 + list(DURATIONS).index(kind))
    previous = 0.0
    samples = []
    for index in range(round(RATE * duration)):
        t = index / RATE
        progress = t / duration
        noise = rng.uniform(-1, 1)
        previous += .16 * (noise - previous)
        envelope = min(1, t / .008) * min(1, (duration - t) / .025)
        if kind == 'click':
            value = (.65 * math.sin(2 * math.pi * 850 * t) + .35 * noise) * math.exp(-t * 64)
        elif kind == 'reel':
            value = previous * (.6 + .4 * math.sin(2 * math.pi * 18 * t) ** 2)
        elif kind == 'stop':
            value = (.45 * previous + .5 * math.sin(2 * math.pi * 180 * t)) * math.exp(-t * 24)
        elif kind == 'land':
            value = .8 * previous * math.exp(-t * 13)
            value += .24 * math.sin(2 * math.pi * (520 * t - 230 * t * t)) * math.exp(-t * 17)
        elif kind == 'collect':
            value = .42 * math.sin(2 * math.pi * (370 * t + 480 * t * t)) * math.exp(-t * 6)
            value += .3 * previous * math.sin(math.pi * progress) ** 2
        elif kind == 'feature':
            value = .36 * math.sin(2 * math.pi * (210 * t + 150 * t * t)) * math.exp(-t * 3)
            value += .16 * math.sin(2 * math.pi * 840 * t) * math.exp(-t * 5) + .23 * previous
        elif kind == 'win':
            value = sum(math.sin(2 * math.pi * frequency * t) * gain * math.exp(-t * decay)
                        for frequency, gain, decay in [(660, .36, 5), (990, .22, 6), (1320, .12, 8)])
        else:
            pulse = t % .09
            value = math.sin(2 * math.pi * 980 * pulse) * math.exp(-pulse * 75) * .45
        samples.append(value * envelope)
    peak = max(max(map(abs, samples)), .001)
    return b''.join(struct.pack('<h', round(max(-1, min(1, sample / peak * .42)) * 32767))
                    for sample in samples)

def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    catalogue = {}
    for kind, duration in DURATIONS.items():
        filename = kind + '-v1.wav'
        target = OUTPUT / filename
        with wave.open(str(target), 'wb') as stream:
            stream.setnchannels(1)
            stream.setsampwidth(2)
            stream.setframerate(RATE)
            stream.writeframes(render(kind, duration))
        catalogue[kind] = {'file': filename, 'duration': duration, 'sampleRate': RATE,
                           'bytes': target.stat().st_size,
                           'sha256': hashlib.sha256(target.read_bytes()).hexdigest()}
    catalogue_path = ROOT / 'client/src/config/original-sfx-assets.json'
    catalogue_path.parent.mkdir(parents=True, exist_ok=True)
    catalogue_path.write_text(json.dumps(catalogue, indent=2) + '\n', encoding='utf-8')

if __name__ == '__main__':
    main()
