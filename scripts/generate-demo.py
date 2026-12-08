"""Generate original, redistributable ambient previews. Requires ffmpeg."""
from pathlib import Path
import math
import random
import struct
import subprocess
import wave

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'public' / 'audio'
OUT.mkdir(parents=True, exist_ok=True)
RATE = 22050
DURATION = 64
NOTES = {
    'sunset': [220, 261.63, 329.63, 392],
    'rain': [196, 246.94, 293.66, 369.99],
    'forest': [174.61, 220, 261.63, 349.23],
    'city': [164.81, 196, 246.94, 329.63],
    'slow': [146.83, 185, 220, 293.66],
    'stars': [261.63, 329.63, 392, 523.25],
}
for name, chord in NOTES.items():
    rng = random.Random(name)
    temp = OUT / f'{name}.wav'
    with wave.open(str(temp), 'wb') as output:
        output.setparams((1, 2, RATE, 0, 'NONE', 'not compressed'))
        for second in range(DURATION):
            chunk = []
            for sample in range(RATE):
                t = second + sample / RATE
                fade = min(t / 3, 1, (DURATION - t) / 4)
                pad = sum(math.sin(2 * math.pi * f * t) * (0.6 + 0.4 * math.sin(t * .18 + i)) for i, f in enumerate(chord)) / 4
                step = int(t * 2) % 8
                note = chord[[0, 2, 1, 3, 2, 1, 3, 2][step]] * 2
                pluck = math.sin(2 * math.pi * note * t) * math.exp(-5 * (t % .5))
                noise = rng.uniform(-1, 1) * .018
                pulse = math.sin(2 * math.pi * 55 * t) * math.exp(-16 * (t % 1))
                value = (pad * .26 + pluck * .12 + noise + pulse * .10) * fade
                chunk.append(struct.pack('<h', int(value * 32767)))
            output.writeframes(b''.join(chunk))
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', str(temp), '-b:a', '96k', str(OUT / f'{name}.mp3')], check=True)
    temp.unlink()
    print(f'Generated {name}')
