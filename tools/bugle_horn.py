"""Synthesize the wave-start bugle call (assets/audio/sfx/horn0.mp3).

Usage:  pip install numpy lameenc
        python tools/bugle_horn.py [output_dir]      (default: assets/audio/sfx)

Writes horn0.mp3 (the "charge" call used in the game). Pass --all to also write the two
alternative calls that were auditioned (reveille-style and call-to-arms).
Traditional bugle calls are public domain; this file uses no third-party audio.

How it works
- Notes: a bugle can only play its harmonic series, so the melody uses written C4 G4 C5 E5 G5
  (pitched as a Bb bugle). One "beat" is 0.15 s.
- Tone: additive synthesis, harmonics 1..15 with amplitude 1/h^(1.6 - 0.9*brightness).
  Brightness is higher during the attack and with note velocity, like a real brass note.
- Articulation: a 2.5 % pitch scoop into each tongued note, 35 ms attack, 60 ms release,
  a short breath-noise burst at the onset, and a delayed 5.2 Hz vibrato on long notes.
- Room: convolution with 1.4 s of exponentially decaying noise (22 % wet).
- Finish: tail trimmed, 0.3 s raised-cosine fade, RMS normalised to -16 dBFS with a peak cap
  of 0.93, gentle tanh saturation (no hard clipping), mono 44.1 kHz MP3 at 160 kbps.
The random generator is seeded, so the output is reproducible.
"""
import os
import sys
import numpy as np
import lameenc

SR = 44100
OUT = next((a for a in sys.argv[1:] if not a.startswith('--')), 'assets/audio/sfx')
rng = np.random.default_rng(7)

# Bugle in Bb: harmonic series notes only (written C4 G4 C5 E5 G5 -> sounding Bb3 F4 Bb4 D5 F5)
NOTE = {'G3': 174.61, 'C4': 233.08, 'G4': 349.23, 'C5': 466.16, 'E5': 587.33, 'G5': 698.46}


def brass_note(freq, dur, vel=1.0, legato=False):
    n = int(dur * SR)
    t = np.arange(n) / SR
    # pitch: slight scoop up into the note, then gentle delayed vibrato
    scoop = 1 - 0.025 * np.exp(-t / 0.025) * (0 if legato else 1)
    vib = 1 + 0.004 * np.sin(2 * np.pi * 5.2 * t) * np.clip((t - 0.25) / 0.3, 0, 1)
    f = freq * scoop * vib
    phase = 2 * np.pi * np.cumsum(f) / SR
    # brightness: more upper harmonics during the attack and with velocity
    att = 0.035 if not legato else 0.015
    env = np.clip(t / att, 0, 1) ** 1.5
    rel = 0.06
    env *= np.clip((dur - t) / rel, 0, 1)
    env *= 1 - 0.12 * np.clip((t - 0.1) / max(dur, 0.2), 0, 1)  # slight decay on long notes
    bright = 0.55 + 0.45 * vel * (0.6 + 0.4 * np.exp(-t / 0.12))
    sig = np.zeros(n)
    for h in range(1, 16):
        if freq * h > 9000:
            break
        amp = (1.0 / h ** (1.6 - 0.9 * bright))
        sig += amp * np.sin(h * phase + rng.uniform(0, 2 * np.pi))
    # breath noise at the onset
    noise = rng.normal(0, 1, n) * np.exp(-t / 0.03) * 0.05
    sig = sig / 4 + noise
    return sig * env * vel


def render(seq, tempo=1.0):
    parts = []
    for i, (note, beats, vel) in enumerate(seq):
        dur = beats * 0.15 / tempo
        legato = i > 0 and seq[i - 1][0] == note
        gap = 0.018
        x = brass_note(NOTE[note], max(dur - gap, 0.05), vel, legato)
        parts.append(np.concatenate([x, np.zeros(int(gap * SR))]))
    return np.concatenate(parts)


def reverb(x, secs=1.4, mix=0.22):
    n = int(secs * SR)
    t = np.arange(n) / SR
    ir = rng.normal(0, 1, n) * np.exp(-t / (secs / 5))
    ir[: int(0.012 * SR)] = 0
    ir /= np.sqrt((ir ** 2).sum())
    L = len(x) + n
    wet = np.fft.irfft(np.fft.rfft(x, L) * np.fft.rfft(ir, L), L)
    dry = np.concatenate([x, np.zeros(n)])
    return dry * (1 - mix) + wet * mix * 3


def finish(x, name):
    x = x - x.mean()
    x = reverb(x)
    # trim tail to where it falls below -50 dB, fade last 0.3 s
    env = np.abs(x)
    last = len(x) - np.argmax(env[::-1] > env.max() * 0.003)
    x = x[: min(len(x), last + int(0.05 * SR))]
    m = int(0.3 * SR)
    x[-m:] *= 0.5 * (1 + np.cos(np.linspace(0, np.pi, m)))
    g = 10 ** (-16 / 20) / np.sqrt(np.mean(x ** 2))
    g = min(g, 0.93 / np.abs(x).max())
    x = np.tanh(x * g * 1.1) / np.tanh(1.1)  # gentle saturation, never hard-clips
    e = lameenc.Encoder(); e.set_bit_rate(160); e.set_in_sample_rate(SR); e.set_channels(1); e.set_quality(2)
    os.makedirs(OUT, exist_ok=True)
    open(f'{OUT}/{name}.mp3', 'wb').write(e.encode((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes()) + e.flush())
    print(name, round(len(x) / SR, 2), 's peak', round(float(np.abs(x).max()), 2), 'rms dB', round(20 * np.log10(np.sqrt(np.mean(x ** 2))), 1))


# 1. "Charge": quick rising triplets, then a held top note (the classic attack call)
charge = [('G4', 1, .8), ('C5', 1, .85), ('E5', 1, .9), ('G5', 2, 1), ('E5', 1, .9), ('G5', 6, 1)]
# 2. Reveille-style opening: bouncing G-C-E figure, ending on a held C
reveille = [('G4', 1, .8), ('C5', 1, .85), ('E5', 1, .9), ('C5', 1, .85), ('G4', 1, .8), ('C5', 1, .85),
            ('E5', 1, .9), ('C5', 1, .85), ('G4', 1, .8), ('C5', 1, .85), ('E5', 1, .9), ('G5', 2, 1), ('C5', 5, .95)]
# 3. Call to arms: three repeated notes, then up the arpeggio to a long top note
call = [('C5', 1, .85), ('C5', 1, .85), ('C5', 1, .85), ('G4', 2, .8), ('C5', 1, .85), ('E5', 1, .9), ('G5', 7, 1)]

finish(render(charge, 1.0), 'horn0')
if '--all' in sys.argv:
    finish(render(reveille, 1.15), 'bugle2_reveille')
    finish(render(call, 1.0), 'bugle3_call')
