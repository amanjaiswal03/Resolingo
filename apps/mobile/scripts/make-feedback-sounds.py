"""Writes the short answer feedback sounds in assets/sounds/.

Run from apps/mobile: python3 scripts/make-feedback-sounds.py
Each sound is a few soft sine notes with a bell-like decay, mono 16-bit 44.1 kHz.
"""
import math
import struct
import wave
from pathlib import Path

RATE = 44_100
OUT = Path(__file__).resolve().parent.parent / "assets" / "sounds"

# (frequency Hz, start s, length s)
SOUNDS = {
    # Bright rising pair: right answer.
    "correct": [(784.0, 0.0, 0.22), (1174.7, 0.09, 0.32)],
    # One even, middle note repeated softly: close, nearly there.
    "close": [(659.3, 0.0, 0.18), (659.3, 0.12, 0.26)],
    # Low falling pair: try again. Kept soft so it never feels like a buzzer.
    "retry": [(392.0, 0.0, 0.2), (311.1, 0.11, 0.3)],
}
PEAK = {"correct": 0.32, "close": 0.28, "retry": 0.3}


def render(notes, peak):
    length = max(start + size for _, start, size in notes) + 0.02
    samples = [0.0] * int(length * RATE)
    for frequency, start, size in notes:
        first = int(start * RATE)
        count = int(size * RATE)
        for i in range(count):
            t = i / RATE
            attack = min(1.0, t / 0.006)
            decay = math.exp(-t * 9.0)
            fade = min(1.0, (count - i) / (0.02 * RATE))
            tone = math.sin(2 * math.pi * frequency * t) + 0.18 * math.sin(4 * math.pi * frequency * t)
            samples[first + i] += tone * attack * decay * fade
    top = max(abs(s) for s in samples) or 1.0
    return [int(s / top * peak * 32_767) for s in samples]


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for name, notes in SOUNDS.items():
        with wave.open(str(OUT / f"{name}.wav"), "wb") as file:
            file.setnchannels(1)
            file.setsampwidth(2)
            file.setframerate(RATE)
            file.writeframes(b"".join(struct.pack("<h", s) for s in render(notes, PEAK[name])))


if __name__ == "__main__":
    main()
