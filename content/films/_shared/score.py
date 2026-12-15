#!/usr/bin/env python3
"""content/films/_shared/score.py — procedural scores for the films (numpy only).

  python3 content/films/_shared/score.py attractor content/audio/attractor.wav

Every score is built from the same small orchestra: detuned polyBLEP saw
"strings", a brighter brass layer, timpani (tuned decaying partials over
filtered noise), inharmonic bells, and an FFT convolution reverb. Brightness
is swept by crossfading a dark and a bright FFT-filtered render, which costs
two filters instead of a time-varying one. Deterministic: fixed seeds.
"""
import sys
import wave
import numpy as np

SR = 44100
rng = np.random.default_rng(7)


def hz(note):
    names = {'C': 0, 'C#': 1, 'D': 2, 'Eb': 3, 'E': 4, 'F': 5, 'F#': 6, 'G': 7, 'Ab': 8, 'A': 9, 'Bb': 10, 'B': 11}
    n, o = note[:-1], int(note[-1])
    return 440.0 * 2 ** ((names[n] + 12 * (o + 1) - 69) / 12)


def saw(freq, n, vib=0.0, vib_rate=5.0, phase0=0.0):
    t = np.arange(n) / SR
    f = freq * (1 + vib * np.sin(2 * np.pi * vib_rate * t + rng.uniform(0, 6.28)))
    dt = f / SR
    ph = (phase0 + np.cumsum(dt)) % 1.0
    y = 2 * ph - 1
    # polyBLEP: smooth the discontinuity to cut most of the aliasing
    a = ph < dt
    x = ph[a] / dt[a]; y[a] -= x + x - x * x - 1
    b = ph > 1 - dt
    x = (ph[b] - 1) / dt[b]; y[b] -= x * x + x + x + 1
    return y


def lowpass(x, cutoff, slope=2.0):
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    X *= 1 / (1 + (f / cutoff) ** (2 * slope)) ** 0.5
    return np.fft.irfft(X, len(x))


def highpass(x, cutoff):
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    X *= 1 - 1 / (1 + (f / cutoff) ** 4) ** 0.5
    return np.fft.irfft(X, len(x))


def env_adsr(n, start, end, atk, rel, total):
    t = np.arange(total) / SR
    e = np.clip((t - start) / atk, 0, 1) * np.clip((end - t) / rel + 1, 0, 1)
    e[t < start] = 0
    return e * e * (3 - 2 * e)


def section(chords, total, voices=6, detune=0.009, vib=0.004):
    """chords: list of (start, end, [notes], gain). Returns (L, R)."""
    L = np.zeros(total); R = np.zeros(total)
    for start, end, notes, gain in chords:
        e = env_adsr(total, start, end, 0.7, 0.9, total)
        idx = np.nonzero(e)[0]
        if len(idx) == 0:
            continue
        s, n = idx[0], idx[-1] - idx[0] + 1
        for note in notes:
            f0 = hz(note)
            for v in range(voices):
                d = 1 + detune * (v / (voices - 1) - 0.5) * 2
                y = saw(f0 * d, n, vib=vib, phase0=rng.uniform()) * e[s:s + n] * gain / (voices * len(notes) ** 0.5)
                pan = v / (voices - 1)
                L[s:s + n] += y * np.cos(pan * np.pi / 2) * 1.4
                R[s:s + n] += y * np.sin(pan * np.pi / 2) * 1.4
    return L, R


def timpani(total, hits, pitch='D2'):
    """hits: list of (time, velocity)."""
    out = np.zeros(total)
    f0 = hz(pitch)
    n = int(SR * 2.5)
    t = np.arange(n) / SR
    body = sum(a * np.sin(2 * np.pi * f0 * r * t) * np.exp(-t * dcy)
               for r, a, dcy in [(1, 1.0, 2.2), (1.5, 0.5, 3.0), (1.98, 0.35, 4.0), (2.44, 0.2, 5.0)])
    thump = lowpass(rng.standard_normal(n) * np.exp(-t * 30), 400)
    stroke = body + thump * 2.0
    for time, vel in hits:
        s = int(time * SR)
        m = min(n, total - s)
        if m > 0:
            out[s:s + m] += stroke[:m] * vel
    return out


def bell(total, at, note, gain=1.0, decay=3.5):
    out = np.zeros(total)
    s = int(at * SR); n = total - s
    if n <= 0:
        return out
    t = np.arange(n) / SR
    f0 = hz(note)
    y = sum(a * np.sin(2 * np.pi * f0 * r * t) * np.exp(-t * decay * (1 + r * 0.35))
            for r, a in [(1, 1.0), (2.0, 0.45), (2.76, 0.35), (5.4, 0.18), (8.93, 0.08)])
    y *= np.clip(t / 0.004, 0, 1)
    out[s:] = y * gain
    return out


def reverb(x, seconds=3.2, mix=0.35, seed=1):
    r = np.random.default_rng(seed)
    n = int(SR * seconds)
    t = np.arange(n) / SR
    ir = r.standard_normal(n) * np.exp(-t * 6.9 / seconds)
    ir = lowpass(ir, 5000)
    ir /= np.sqrt(np.sum(ir ** 2))
    size = len(x) + n
    wet = np.fft.irfft(np.fft.rfft(x, size) * np.fft.rfft(ir, size), size)[:len(x)]
    return x * (1 - mix) + wet * mix * 3.0


def write(path, L, R):
    peak = max(np.abs(L).max(), np.abs(R).max(), 1e-9)
    L = L / peak * 0.89; R = R / peak * 0.89
    data = (np.stack([L, R], 1) * 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(data.tobytes())


# ---------------------------------------------------------------------------
# "An unreasonable expenditure of finite time." 26 s. A D-minor ascent whose
# harmonic rhythm accelerates into a full blaze at 18 s, cut dead at 19 s.
# Then a bell under each title card.
# ---------------------------------------------------------------------------
def attractor():
    dur, CUT = 26.0, 19.0
    N = int(dur * SR)
    t = np.arange(N) / SR
    chords = [
        (0.8, 5.4,  ['D2', 'A2', 'D3', 'F3'], 0.55),
        (4.6, 8.5,  ['Bb1', 'F2', 'D3', 'F3', 'Bb3'], 0.6),
        (7.8, 11.0, ['G1', 'D2', 'Bb2', 'G3', 'D4'], 0.7),
        (10.4, 13.3, ['F2', 'A2', 'D3', 'A3', 'D4', 'F4'], 0.8),
        (12.8, 15.2, ['Bb1', 'Bb2', 'F3', 'D4', 'F4', 'Bb4'], 0.9),
        (14.8, 16.9, ['C2', 'G2', 'C3', 'E3', 'G4', 'C5', 'E5'], 1.0),
        (16.5, 18.3, ['A1', 'A2', 'E3', 'A3', 'C#4', 'E4', 'A4', 'C#5'], 1.1),
        (17.9, 19.6, ['D2', 'D3', 'A3', 'D4', 'F4', 'A4', 'D5', 'F5', 'A5'], 1.25),
    ]
    sL, sR = section(chords, N)
    # brass: the middle of each chord from the fourth chord on, rawer and less detuned
    brass = [(s, e, [n for n in notes if n[-1] in '34'], g * 0.9) for s, e, notes, g in chords[3:]]
    bL, bR = section(brass, N, voices=3, detune=0.003, vib=0.002)

    swell = 0.04 + 0.96 * np.clip(t / 18.0, 0, 1) ** 2.3
    bright = np.clip((t - 2) / 16.0, 0, 1) ** 1.6
    def tone(x, lo, hi):
        return lowpass(x, lo) * (1 - bright) + lowpass(x, hi) * bright
    L = tone(sL, 600, 4200) * swell + tone(bL, 300, 3000) * swell * np.clip((t - 10) / 6, 0, 1) * 0.8
    R = tone(sR, 600, 4200) * swell + tone(bR, 300, 3000) * swell * np.clip((t - 10) / 6, 0, 1) * 0.8

    # timpani: a roll that starts at 13 s, accelerates, and lands on the downbeat at 17.9
    hits, k = [], 13.0
    while k < 17.9:
        rate = 3 + 22 * ((k - 13) / 4.9) ** 2
        hits.append((k, 0.15 + 0.5 * ((k - 13) / 4.9) ** 1.5 * (0.85 + 0.3 * rng.uniform())))
        k += 1 / rate
    hits.append((17.9, 1.4))
    tim = timpani(N, hits, 'D2') * 0.55
    L += tim; R += tim

    L = reverb(L, mix=0.3, seed=1); R = reverb(R, mix=0.3, seed=2)
    cut = int(CUT * SR)
    L[cut:] = 0; R[cut:] = 0  # cut to black: the room goes with it

    # after the cut: one bell for the phrase, a lower one for the name
    b = bell(N, CUT + 0.95, 'D3', 0.5) + bell(N, CUT + 5.05, 'A2', 0.35, decay=2.5)
    bL = reverb(b, seconds=4.0, mix=0.45, seed=3); bR = reverb(b, seconds=4.0, mix=0.45, seed=4)
    peak = max(np.abs(L).max(), 1e-9)
    L += bL * peak * 0.35; R += bR * peak * 0.35
    return L, R


def pad(N, start, end, notes, gain=1.0, cutoff=1400, voices=5):
    L, R = section([(start, end, notes, gain)], N, voices=voices)
    return lowpass(L, cutoff), lowpass(R, cutoff)


def ticks(N, start, end, rate, gain=0.3):
    out = np.zeros(N)
    click = highpass(rng.standard_normal(600) * np.exp(-np.arange(600) / 60), 1800)
    tock = lowpass(rng.standard_normal(900) * np.exp(-np.arange(900) / 120), 900)
    k, i = start, 0
    while k < end:
        s = int(k * SR); c = click if i % 2 == 0 else tock
        out[s:s + len(c)] += c[:max(0, N - s)] * gain
        k += 1 / rate; i += 1
    return out


def shepard(N, t, octaves_per_sec, gain=0.2, base=55.0):
    """Endlessly rising tone: octave-spaced sines under a fixed bell-shaped spectral window."""
    pos = np.cumsum(octaves_per_sec) / SR   # how many octaves we have risen
    out = np.zeros(N)
    for k in range(8):
        o = (k + pos) % 8                     # each partial's octave position, wrapping
        f = base * 2 ** o
        w = np.exp(-((o - 4) ** 2) / 3.0)     # loud in the middle, silent at the wrap
        ph = np.cumsum(2 * np.pi * f / SR)
        out += np.sin(ph) * w + np.sin(ph * 3) * w * 0.08
    return out * gain


def glide(N, start, end, f0, f1, gain=0.3):
    s, e = int(start * SR), int(end * SR)
    n = e - s
    k = np.linspace(0, 1, n)
    f = f0 * (f1 / f0) ** (k ** 1.6)
    y = np.sin(np.cumsum(2 * np.pi * f / SR)) * np.sin(np.pi * k) ** 0.5 * gain
    out = np.zeros(N); out[s:e] = y
    return out


def finish(L, R, bells, verb=0.3):
    L = reverb(L, mix=verb, seed=1); R = reverb(R, mix=verb, seed=2)
    b = sum(bell(len(L), at, note, g) for at, note, g in bells)
    peak = max(np.abs(L).max(), 1e-9)
    L += reverb(b, 4.0, 0.45, 3) * peak * 0.4; R += reverb(b, 4.0, 0.45, 4) * peak * 0.4
    return L, R


# Sisyphus: a clock, a dutiful pedal that climbs i–iv–V, the correction, then an
# entirely unearned D major.
def sisyphus():
    N = int(22 * SR); t = np.arange(N) / SR
    L = np.zeros(N); R = np.zeros(N)
    for s, e, notes, g in [(0.6, 5.6, ['D2', 'A2', 'F3'], 0.5), (5.0, 9.6, ['G2', 'D3', 'Bb3'], 0.6), (9.0, 12.62, ['A2', 'E3', 'C#4', 'G3'], 0.75)]:
        l, r = pad(N, s, e, notes, g, cutoff=900)
        L += l; R += r
    swell = 0.3 + 0.7 * np.clip(t / 12.6, 0, 1) ** 1.5
    L *= swell; R *= swell
    cut = int(12.62 * SR); L[cut:] = 0; R[cut:] = 0
    tk = ticks(N, 1.0, 12.6, 2.0, 0.35); L += tk; R += tk
    hit = timpani(N, [(12.62, 1.6)], 'D2') * 0.8; L += hit; R += hit
    l, r = pad(N, 14.0, 19.6, ['D2', 'A2', 'D3', 'F#3', 'A3', 'D4'], 0.7, cutoff=1800)
    L += l * 0.9; R += r * 0.9
    return finish(L, R, [(18.9, 'D4', 0.5), (20.35, 'A3', 0.35)])


# Babel: a Shepard tone that rises faster as the camera climbs, and comes apart
# when the camera loses its nerve.
def babel():
    N = int(22 * SR); t = np.arange(N) / SR
    climb = np.clip((t - 1.5) / 15.5, 0, 1)
    rate = 0.06 + 0.55 * climb ** 3
    rate[t > 17.1] = -1.6 * np.clip((t[t > 17.1] - 17.1) / 1.6, 0, 1)
    sh = shepard(N, t, rate, 0.25)
    env = np.clip(t / 2.0, 0, 1) * (1 - np.clip((t - 17.6) / 1.2, 0, 1))
    sh *= env
    l, r = pad(N, 0.5, 18.2, ['D2', 'A2'], 0.35, cutoff=500)
    L = sh + l * env; R = sh + r * env
    return finish(L, R, [(18.95, 'D4', 0.5), (20.55, 'A3', 0.35)], verb=0.4)


# Crown: dust shimmer while matter assembles, a short fanfare for the reign, which
# sags flat as the gold lets go; then sand.
def crown():
    N = int(20 * SR); t = np.arange(N) / SR
    L = np.zeros(N); R = np.zeros(N)
    gr = np.random.default_rng(11)
    for _ in range(900):   # shimmer: tiny high sine grains, denser as the form arrives
        at = gr.uniform(0.5, 7.4) ** 0.85 * 7.4 ** 0.15
        n = int(SR * gr.uniform(0.04, 0.12)); s = int(at * SR)
        f = hz('D5') * 2 ** (gr.choice([0, 3, 7, 10, 12, 15, 19, 24]) / 12)
        g = np.sin(2 * np.pi * f * np.arange(n) / SR) * np.hanning(n) * 0.05
        pan = gr.uniform()
        L[s:s + n] += g * (1 - pan); R[s:s + n] += g * pan
    # fanfare: brass-ish saws, D major, sustained through the reign...
    sec_L, sec_R = section([(7.15, 11.2, ['D3', 'F#3', 'A3', 'D4', 'F#4', 'A4'], 1.0)], N, voices=3, detune=0.003)
    # ...then sagging a whole tone flat as the dust lets go
    sag = 2 ** (-2 * np.clip((t - 10.4) / 2.0, 0, 1) ** 1.5 / 12)
    idx = np.clip(np.cumsum(sag) - 1, 0, N - 1).astype(int)
    L += lowpass(sec_L[idx], 2600) * 0.8; R += lowpass(sec_R[idx], 2600) * 0.8
    hits = timpani(N, [(7.15, 1.0)], 'D2') * 0.6; L += hits; R += hits
    sand = lowpass(highpass(rng.standard_normal(N), 2500), 9000) * 0.05
    sand *= np.clip((t - 10.6) / 1.5, 0, 1) * (1 - np.clip((t - 14.5) / 1.4, 0, 1))
    L += sand; R += sand * 0.9
    return finish(L, R, [(16.25, 'D4', 0.5), (18.05, 'A3', 0.35)])


# Eclipse: a low beating drone, high strings that tighten as he nears the sun, a
# falling-star glide, and the sound of something small arriving a long way off.
def eclipse():
    N = int(20 * SR); t = np.arange(N) / SR
    drone = sum(np.sin(2 * np.pi * f * t) for f in [hz('A1'), hz('A1') * 1.004, hz('E2')]) * 0.12
    drone *= np.clip(t / 3, 0, 1) * (1 - np.clip((t - 16.4) / 1.0, 0, 1))
    hl, hr = section([(1.5, 10.8, ['A4', 'E5'], 0.4), (9.8, 12.6, ['A4', 'Bb4', 'E5', 'F5'], 0.55)], N, voices=6, detune=0.006)
    climb = np.clip((t - 1.5) / 9.5, 0, 1) ** 2
    L = drone + lowpass(hl, 3200) * climb; R = drone + lowpass(hr, 3200) * climb
    cut = int(12.45 * SR); L[cut:] -= lowpass(hl, 3200)[cut:] * climb[cut:]; R[cut:] -= lowpass(hr, 3200)[cut:] * climb[cut:]
    g = glide(N, 12.4, 16.3, 1900, 180, 0.12); L += g; R += g
    boom = timpani(N, [(16.25, 0.5)], 'A1') * 0.35; L += boom; R += boom
    return finish(L, R, [(17.0, 'A3', 0.5), (18.5, 'E3', 0.35)], verb=0.45)


SCORES = {'attractor': attractor, 'sisyphus': sisyphus, 'babel': babel, 'crown': crown, 'eclipse': eclipse}

if __name__ == '__main__':
    name, out = sys.argv[1], sys.argv[2]
    write(out, *SCORES[name]())
    print(out)
