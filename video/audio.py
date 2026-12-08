#!/usr/bin/env python3
"""Procedural sound design + final mix for the Juliane Koepcke documentary.

Everything is synthesised from noise and oscillators (no samples), driven by
shots.json (kind + params per shot, absolute seconds).

    python -I audio.py [--voice VOICE.mp3] [--out OUTDIR]

Writes OUTDIR/bed.wav (ambience bed alone, 48 kHz stereo, 24-bit) and
OUTDIR/mix.wav (voice centred + ducked bed, loudness-normalised to -14 LUFS,
true peak <= -1.5 dBTP via ffmpeg limiter + two-pass linear loudnorm).

Layers: drone/pad (chord timeline), wind (fall/sky), rain (storm, window,
rainy jungle), thunder at every p.flash + breakup, cabin rumble (window),
distant airliner (sky with plane), insects/birds/frogs (jungle, by mood),
brook (jungle water) / river flow (river), search-plane drone (aerial),
hard silence for the black shot. Bed is calibrated to sit ~19 LU under the
voice in ordinary shots and is side-chain ducked by the voice.
"""
import argparse
import json
import os
import subprocess
import sys

import numpy as np
import soundfile as sf
from scipy import signal

HERE = os.path.dirname(os.path.abspath(__file__))
SCRATCH = "/tmp/claude-0/s/817361853106/scratchpad"
SR = 48000
CR = 100  # control rate (Hz) for envelopes

ap = argparse.ArgumentParser()
ap.add_argument("--voice", default=f"{SCRATCH}/koepcke_voiceover_normalized.mp3")
ap.add_argument("--out", default=f"{SCRATCH}/out")
ap.add_argument("--bed-below-voice", type=float, default=19.0,
                help="LU the bed sits under the voice in ordinary shots")
args = ap.parse_args()
os.makedirs(args.out, exist_ok=True)

D = json.load(open(os.path.join(HERE, "shots.json")))
SHOTS = D["shots"]
T = float(D["total"])
N = int(round(T * SR))
NC = int(np.ceil(T * CR)) + 2
TC = np.arange(NC) / CR
rng = np.random.default_rng(508)

INFO = {"map", "card", "quote", "title", "seats", "plane", "stream", "timeline",
        "book", "canopyx"}


def log(*a):
    print(*a, flush=True)


# ----------------------------------------------------------------- helpers
def db(x):
    return 10 ** (x / 20.0)


def smooth(ctrl, sec):
    """Raised-cosine smoothing of a control-rate curve => crossfades of ~sec."""
    w = max(3, int(sec * CR) | 1)
    k = np.hanning(w)
    k /= k.sum()
    pad = w // 2
    x = np.pad(ctrl, pad, mode="edge")
    return np.convolve(x, k, mode="valid")[: len(ctrl)]


def seg(a, b):
    return slice(int(a * CR), min(NC, int(np.ceil(b * CR))))


def ctrl_to_audio(c, i0, i1):
    t = np.arange(i0, i1) / SR
    return np.interp(t, TC, c).astype(np.float32)


def slow_noise(n_ctrl, rate, lo=0.0, hi=1.0, seed=None):
    """Smooth random curve at control rate, ~rate Hz variation, in [lo,hi]."""
    r = np.random.default_rng(seed) if seed is not None else rng
    npts = int(n_ctrl / CR * rate) + 4
    pts = r.random(npts)
    x = np.linspace(0, npts - 3, n_ctrl)
    idx = np.minimum(np.floor(x).astype(int), npts - 4)
    f = x - idx
    p0, p1, p2, p3 = pts[idx], pts[idx + 1], pts[idx + 2], pts[idx + 3]
    # Catmull-Rom
    v = 0.5 * ((2 * p1) + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f ** 2
               + (-p0 + 3 * p1 - 3 * p2 + p3) * f ** 3)
    v = np.clip(v, 0, 1)
    return lo + (hi - lo) * v


def slow_audio(n, rate, lo, hi, seed=None):
    c = slow_noise(int(n / SR * CR) + 2, rate, lo, hi, seed)
    return np.interp(np.arange(n) / SR * CR, np.arange(len(c)), c).astype(np.float32)


def noise(n, ch=2):
    return rng.standard_normal((ch, n)).astype(np.float32)


def bp(x, lo, hi, order=2):
    sos = signal.butter(order, [lo, hi], "bandpass", fs=SR, output="sos")
    return signal.sosfilt(sos, x, axis=-1).astype(np.float32)


def lp(x, f, order=2):
    sos = signal.butter(order, f, "lowpass", fs=SR, output="sos")
    return signal.sosfilt(sos, x, axis=-1).astype(np.float32)


def hp(x, f, order=2):
    sos = signal.butter(order, f, "highpass", fs=SR, output="sos")
    return signal.sosfilt(sos, x, axis=-1).astype(np.float32)


def brown(n, ch=2):
    w = noise(n, ch)
    y = signal.lfilter([1.0], [1.0, -0.997], w, axis=-1).astype(np.float32)
    return hp(y, 18)


def pink(n, ch=2):
    # Paul Kellet-ish approximation via filtering white
    b = [0.049922035, -0.095993537, 0.050612699, -0.004408786]
    a = [1, -2.494956002, 2.017265875, -0.522189400]
    return signal.lfilter(b, a, noise(n, ch), axis=-1).astype(np.float32)


def norm(x, rms=0.1):
    r = float(np.sqrt(np.mean(x.astype(np.float64) ** 2)) + 1e-12)
    return (x * (rms / r)).astype(np.float32)


def pan2(mono, p):
    """p in [-1,1] equal-power."""
    a = (p + 1) * np.pi / 4
    return np.stack([mono * np.cos(a), mono * np.sin(a)]).astype(np.float32)


BED = np.zeros((2, N), np.float32)


def render(env, gen, name, pad=0.5):
    """Generate `gen(i0, i1)` -> (2,n) only where env>0 and add env*sound."""
    act = env > 1e-4
    if not act.any():
        return
    d = np.diff(np.concatenate([[0], act.astype(int), [0]]))
    starts, ends = np.where(d == 1)[0], np.where(d == -1)[0]
    # merge close ranges
    ranges = []
    for s, e in zip(starts, ends):
        s, e = max(0, s - int(pad * CR)), min(NC, e + int(pad * CR))
        if ranges and s - ranges[-1][1] < 3 * CR:
            ranges[-1][1] = e
        else:
            ranges.append([s, e])
    tot = 0
    for s, e in ranges:
        i0, i1 = int(s / CR * SR), min(N, int(e / CR * SR))
        if i1 - i0 < 10:
            continue
        snd = gen(i0, i1)
        BED[:, i0:i1] += snd * ctrl_to_audio(env, i0, i1)
        tot += (i1 - i0) / SR
    log(f"  {name:<14s} {len(ranges):3d} ranges, {tot:7.1f} s")


def shots_of(*kinds):
    return [s for s in SHOTS if s["kind"] in kinds]


def P(s):
    return s.get("p", {}) or {}


# --------------------------------------------------------------- envelopes
def env_where(pred, value=1.0, fade=1.5):
    c = np.zeros(NC)
    for s in SHOTS:
        v = pred(s)
        if v:
            c[seg(s["start"], s["end"])] = value if v is True else v
    return smooth(c, fade)


BLACK = [(s["start"], s["end"]) for s in shots_of("black")]
BREAKUP = [P(s)["breakup"] for s in SHOTS if "breakup" in P(s)]
FLASHES = sorted(t for s in SHOTS for t in P(s).get("flash", []))
log(f"total {T:.2f}s  shots {len(SHOTS)}  flashes {FLASHES}  breakup {BREAKUP}  black {BLACK}")

# storm intensity curve (sky/window: storm -> stormTo across the shot)
STORM = np.zeros(NC)
for s in SHOTS:
    p = P(s)
    if s["kind"] in ("sky", "window") and "storm" in p:
        sl = seg(s["start"], s["end"])
        n = sl.stop - sl.start
        STORM[sl] = np.linspace(p["storm"], p.get("stormTo", p["storm"]), n)
        if "quiet" in p:  # eerie stillness after the break-up
            q = int(p["quiet"] * CR)
            STORM[q:sl.stop] = 0.0
    if s["kind"] == "quote" and s["start"] > 250 and s["end"] < 320:
        STORM[seg(s["start"], s["end"])] = 0.85  # storm continues under the quote
STORM = smooth(STORM, 1.5)

# ------------------------------------------------------------------- DRONE
log("drone")
# chord timeline: (start, midi notes, brightness 0..1)
CHORDS = [
    (0.0, [33, 40, 45, 48, 52], 0.25),       # Am  (fall intro)
    (36.0, [33, 40, 47, 48, 52], 0.3),       # Am add9
    (76.0, [29, 36, 45, 48, 52], 0.45),      # Fmaj7 - Panguana, home
    (115.0, [33, 40, 45, 48, 55], 0.45),     # Am7
    (142.0, [29, 36, 41, 45, 52], 0.5),      # Fmaj7
    (163.0, [26, 38, 45, 50, 53], 0.35),     # Dm - Christmas Eve
    (208.0, [34, 41, 46, 50, 53], 0.35),     # Bb
    (233.0, [26, 33, 41, 45, 50], 0.3),      # Dm (darkening)
    (247.0, [33, 34, 40, 45, 46], 0.2),      # A/Bb cluster - storm
    (300.0, [33, 40, 46, 57, 64], 0.15),     # falling: thin and high
    (319.6, [26, 33, 41, 45, 50], 0.2),      # Dm - Alone
    (409.0, [24, 31, 39, 43, 50], 0.2),      # Cm-ish - search planes
    (439.0, [26, 33, 41, 45, 52], 0.3),      # Dm add9
    (445.0, [33, 40, 45, 48, 52], 0.4),      # Am - follow the water
    (491.0, [28, 35, 43, 47, 50], 0.25),     # Em - rain, night
    (541.0, [24, 31, 39, 46, 51], 0.2),      # Cm7 - planes fade, alone
    (561.0, [28, 35, 40, 43, 47], 0.2),      # Em - the wound
    (618.0, [24, 31, 40, 43, 48], 0.4),      # C - day 10, the boat
    (652.0, [28, 35, 40, 43, 47], 0.25),     # Em - gasoline
    (673.6, [29, 36, 45, 48, 55], 0.55),     # Fmaj7 - voices
    (704.0, [24, 31, 43, 48, 52], 0.65),     # C - rescue, warm
    (722.0, [29, 36, 45, 48, 52], 0.7),      # F - father waiting
    (737.4, [33, 40, 45, 48, 52], 0.3),      # Am - aftermath
    (766.0, [26, 33, 41, 45, 52], 0.3),      # Dm add9 - Herzog
    (799.5, [29, 36, 45, 48, 55], 0.5),      # Fmaj7 - Why her?
    (836.0, [33, 40, 45, 48, 52], 0.35),     # Am - question
    (847.0, [29, 36, 45, 48, 55], 0.55),     # Fmaj7
    (861.0, [24, 31, 43, 48, 52, 55], 0.7),  # C (add 5th) - resolve
    (884.0, [24, 31, 40, 43, 48, 50], 0.6),  # Cadd9 end card
]
XF = 4.0  # chord crossfade seconds


def drone_chord(i0, i1, notes, bright, seed):
    n = i1 - i0
    t = np.arange(i0, i1, dtype=np.float64) / SR
    r = np.random.default_rng(seed)
    out = np.zeros((2, n), np.float32)
    for k, m in enumerate(notes):
        f = 440.0 * 2 ** ((m - 69) / 12)
        amp = 1.0 / (1 + 0.35 * k)
        if m < 36:
            amp *= 1.3
        for side, det in ((0, -1), (1, 1)):
            cents = det * (3 + 2 * r.random())
            ff = f * 2 ** (cents / 1200)
            ph = r.random() * 2 * np.pi
            # slow vibrato of the pitch (very slight) for life
            vib = 0.0015 * np.sin(2 * np.pi * (0.05 + 0.05 * r.random()) * t + r.random() * 6)
            phase = 2 * np.pi * ff * t * (1 + vib) + ph
            s = np.sin(phase)
            s += (0.18 + 0.25 * bright) * np.sin(2 * phase + 1.1)
            s += (0.06 + 0.15 * bright) * np.sin(3 * phase + 0.4)
            s += 0.05 * bright * np.sin(4 * phase + 2.0)
            trem = 0.65 + 0.35 * np.sin(2 * np.pi * (0.03 + 0.07 * r.random()) * t
                                        + r.random() * 6)
            out[side] += (amp * s * trem).astype(np.float32)
    return out


DRONE = np.zeros((2, N), np.float32)
for ci, (st, notes, br) in enumerate(CHORDS):
    en = CHORDS[ci + 1][0] if ci + 1 < len(CHORDS) else T
    a, b = max(0.0, st - XF / 2), min(T, en + XF / 2)
    i0, i1 = int(a * SR), int(b * SR)
    snd = drone_chord(i0, i1, notes, br, 100 + ci)
    tt = np.arange(i0, i1) / SR
    g = np.ones(i1 - i0, np.float32)
    if ci > 0:
        g *= np.clip((tt - (st - XF / 2)) / XF, 0, 1)
    if ci + 1 < len(CHORDS):
        g *= np.clip(((en + XF / 2) - tt) / XF, 0, 1)
    g = np.sin(g * np.pi / 2) ** 2  # equal-ish power crossfade
    DRONE[:, i0:i1] += snd * g
# soften: gentle lowpass, slight air of filtered noise ("breath" of the pad)
DRONE = lp(DRONE, 1400, 2)
DRONE += norm(lp(bp(pink(N), 200, 2500), 1200), 0.02) * db(-6)
DRONE = norm(DRONE, 0.1)

# drone level: swells in the storm, a touch more present at rescue + ending
dl = np.full(NC, 0.0)  # dB
for s in SHOTS:
    sl = seg(s["start"], s["end"])
    if s["kind"] in INFO:
        dl[sl] = 1.0  # infographics: the drone carries the bed (others are absent)
dl += 7.0 * STORM
dl[seg(673.6, 737.4)] += 1.5
dl[seg(847.0, T)] += 2.0
dl[seg(300.19, 317.34)] += 3.0
dl = smooth(dl, 3.0)
BED += DRONE * ctrl_to_audio(db(dl), 0, N)
del DRONE

# -------------------------------------------------------------------- WIND
log("wind")


def wind_gen(fall):
    def g(i0, i1):
        n = i1 - i0
        w = noise(n)
        low = bp(w, 80, 700, 2)
        mid = bp(noise(n), 300, 1800, 2)
        out = norm(low, 0.1) * slow_audio(n, 0.35, 0.4, 1.0)
        out += norm(mid, 0.1) * slow_audio(n, 0.25, 0.1, 0.8) * (1.2 if fall else 0.6)
        # whistles: narrow bands with independent gusting
        for fc in (520, 780, 1150):
            nb = bp(noise(n), fc * 0.93, fc * 1.07, 2)
            out += norm(nb, 0.1) * slow_audio(n, 0.18, 0.0, 0.55) ** 2 * 0.6
        if fall:  # buffeting / rush
            rush = bp(noise(n), 400, 5000, 2)
            flut = 1 + 0.35 * np.sin(2 * np.pi * slow_audio(n, 0.3, 5, 11).astype(np.float64).cumsum() / SR)
            out += norm(rush, 0.1) * flut.astype(np.float32) * 0.9
        return norm(out, 0.1)
    return g


wind_sky = np.zeros(NC)
wind_fall = np.zeros(NC)
for s in SHOTS:
    p, sl = P(s), seg(s["start"], s["end"])
    if s["kind"] == "fall":
        wind_fall[sl] = db(-1 + 3 * p.get("spin", 0.5))
    elif s["kind"] == "sky":
        wind_sky[sl] = db(-5)
        if "quiet" in p:
            wind_sky[int(p["quiet"] * CR):sl.stop] = db(-3)  # just the wind, still
    elif s["kind"] == "quote" and 250 < s["start"] < 320:
        wind_sky[sl] = db(-10)
wind_sky = smooth(wind_sky, 1.5) * db(8 * STORM)
wind_fall = smooth(wind_fall, 1.5)
render(wind_sky, wind_gen(False), "wind sky")
render(wind_fall, wind_gen(True), "wind fall")

# -------------------------------------------------------------------- RAIN
log("rain")


def rain_gen(kind):
    def g(i0, i1):
        n = i1 - i0
        hiss = bp(pink(n), 700, 9000, 2)
        out = norm(hiss, 0.1)
        # droplet patter: sparse impulses through a bright resonance
        rate = {"storm": 900, "window": 500, "jungle": 600}[kind]
        imp = np.zeros((2, n), np.float32)
        for c in range(2):
            k = rng.poisson(rate * n / SR)
            pos = rng.integers(0, n, k)
            imp[c, pos] = rng.standard_normal(k).astype(np.float32) * (rng.random(k) ** 3)
        if kind == "jungle":  # drops on big leaves: lower, woodier
            pat = bp(imp, 900, 3200, 2)
        else:
            pat = bp(imp, 1800, 7000, 2)
        out += norm(pat, 0.1) * 0.7
        out *= slow_audio(n, 0.2, 0.75, 1.0)
        if kind == "window":  # heard through the fuselage: muffled, drumming
            out = lp(out, 3500, 2) + norm(bp(noise(n), 150, 900), 0.1) * 0.4
        return norm(out, 0.1)
    return g


rain_storm = np.zeros(NC)
rain_win = np.zeros(NC)
rain_jng = np.zeros(NC)
for s in SHOTS:
    p, sl = P(s), seg(s["start"], s["end"])
    if s["kind"] == "sky" and (p.get("rain") or p.get("storm", 0) > 0.3 or p.get("stormTo", 0) > 0.3):
        rain_storm[sl] = db(-2) * max(p.get("rain", 0.5), 0.3)
        if "quiet" in p:
            rain_storm[int(p["quiet"] * CR):sl.stop] = 0
    elif s["kind"] == "window":
        rain_win[sl] = db(-3) * (0.8 if p.get("dark") else 1.0)
    elif s["kind"] == "quote" and 250 < s["start"] < 320:
        rain_win[sl] = db(-8)
    elif s["kind"] == "jungle" and p.get("rain"):
        rain_jng[sl] = db(-4) * p["rain"]
rain_storm = smooth(rain_storm, 1.5) * np.clip(STORM * 1.3, 0.2, 1.0)
render(rain_storm, rain_gen("storm"), "rain storm")
render(smooth(rain_win, 1.2), rain_gen("window"), "rain window")
render(smooth(rain_jng, 2.0), rain_gen("jungle"), "rain jungle")

# ------------------------------------------------------------------- CABIN
log("cabin")


def cabin_gen(i0, i1):
    n = i1 - i0
    t = np.arange(i0, i1, dtype=np.float64) / SR
    rum = norm(lp(brown(n), 260, 2), 0.1)
    eng = np.zeros(n)
    for f0, ph in ((68.0, 0.0), (68.6, 1.3), (102.3, 2.1), (102.9, 0.7)):
        for h, a in ((1, 1.0), (2, 0.5), (3, 0.25), (4, 0.15)):
            eng += a * np.sin(2 * np.pi * f0 * h * t + ph * h)
    eng = norm(eng.astype(np.float32)[None, :].repeat(2, 0), 0.1)
    # turbulence: jolts (random AM 1-5 Hz) + sudden drops
    jolt = slow_audio(n, 3.0, 0.5, 1.3) * slow_audio(n, 0.5, 0.7, 1.0)
    # rattles: overhead bins, trim
    imp = np.zeros((2, n), np.float32)
    k = int(60 * n / SR)
    pos = rng.integers(0, n, k)
    imp[rng.integers(0, 2, k), pos] = rng.standard_normal(k).astype(np.float32)
    rat = norm(bp(imp, 1500, 4500, 2), 0.1) * slow_audio(n, 1.0, 0.0, 1.0) ** 2
    out = rum * 1.0 + eng * 0.45 + rat * 0.25
    return norm(lp(out, 5000), 0.1) * jolt


cab = env_where(lambda s: s["kind"] == "window" and (db(-6) if P(s).get("dark") else db(-1)), fade=1.2)
render(cab, cabin_gen, "cabin")


# ------------------------------------------- distant airliner (sky/plane)
def turboprop_gen(f0, lpf, wob):
    def g(i0, i1):
        n = i1 - i0
        t = np.arange(i0, i1, dtype=np.float64) / SR
        drift = 1 + wob * (slow_audio(n, 0.08, -1, 1).astype(np.float64))
        ph = 2 * np.pi * np.cumsum(f0 * drift) / SR
        s = np.zeros(n)
        for h, a in ((1, 1.0), (2, 0.6), (3, 0.45), (4, 0.2), (5, 0.15), (6, 0.08)):
            s += a * np.sin(h * ph + 0.7 * h)
        s *= 1 + 0.15 * np.sin(2 * np.pi * 0.9 * t)  # beating between engines
        tone = norm(np.stack([s, s]).astype(np.float32), 0.1)
        air = norm(bp(noise(n), 120, 900), 0.1) * 0.5
        out = lp(tone + air, lpf, 2)
        out *= slow_audio(n, 0.15, 0.6, 1.0)  # atmospheric fluctuation
        return norm(out, 0.1)
    return g


log("planes")
skyplane = np.zeros(NC)
for s in SHOTS:
    p, sl = P(s), seg(s["start"], s["end"])
    if s["kind"] == "sky" and p.get("plane") and "breakup" not in p:
        skyplane[sl] = db(-9)
    if s["kind"] == "sky" and "breakup" in p:
        skyplane[seg(s["start"], p["breakup"])] = db(-9)
skyplane = smooth(skyplane, 1.5)
render(skyplane, turboprop_gen(94.0, 900, 0.004), "sky airliner")

aer = np.zeros(NC)
for s in SHOTS:
    p, sl = P(s), seg(s["start"], s["end"])
    if s["kind"] == "aerial" and p.get("plane"):
        n = sl.stop - sl.start
        x = np.linspace(0, 1, n)
        if p.get("planeAway"):
            aer[sl] = db(-4) * np.clip(1 - x, 0, 1) ** 1.6   # fading away
        else:
            aer[sl] = db(-4) * np.sin(np.pi * np.clip(0.15 + 0.85 * x, 0, 1)) ** 0.7  # passes over
aer = smooth(aer, 1.5)
render(aer, turboprop_gen(82.0, 1300, 0.02), "search plane")

# ----------------------------------------------------------------- JUNGLE
log("jungle")


def cicada_gen(i0, i1):
    n = i1 - i0
    t = np.arange(i0, i1, dtype=np.float64) / SR
    out = np.zeros((2, n), np.float32)
    for fc, rate, pn in ((4300, 55, -0.6), (5600, 72, 0.5), (6900, 90, 0.1), (5000, 63, 0.8)):
        b = bp(noise(n, 1)[0], fc * 0.9, fc * 1.1, 2)
        puls = (np.abs(np.sin(np.pi * rate * t)) ** 6).astype(np.float32)
        swell = slow_audio(n, 0.08, 0.0, 1.0) ** 2
        out += pan2(norm(b, 0.1) * puls * swell, pn)
    return norm(out, 0.1)


def cricket_gen(i0, i1):
    n = i1 - i0
    t = np.arange(n, dtype=np.float64) / SR
    out = np.zeros((2, n), np.float32)
    r = np.random.default_rng(i0)
    for k in range(7):
        f = r.uniform(3800, 5200)
        prate = r.uniform(25, 45)   # pulses within a chirp
        crate = r.uniform(0.8, 2.2)  # chirps per second
        npul = r.integers(2, 5)
        cph = (t * crate + r.random()) % 1.0
        on = (cph < npul / prate).astype(np.float32)
        puls = (np.sin(np.pi * prate * t) ** 2).astype(np.float32)
        s = np.sin(2 * np.pi * f * t).astype(np.float32) * on * puls
        dist = r.uniform(0.25, 1.0)
        out += pan2(s * dist * slow_audio(n, 0.05, 0.3, 1.0, seed=int(r.integers(1 << 30))), r.uniform(-0.9, 0.9))
    return norm(out, 0.1)


def bird_gen(i0, i1):
    n = i1 - i0
    out = np.zeros((2, n), np.float32)
    r = np.random.default_rng(i0 + 7)
    tpos = r.uniform(0, 2.0)
    while tpos < n / SR - 1:
        # a call: 1-5 notes of short frequency sweeps
        f0 = r.uniform(1800, 4200)
        notes = r.integers(1, 6)
        pn = r.uniform(-0.8, 0.8)
        amp = r.uniform(0.3, 1.0)
        tt = tpos
        for _ in range(notes):
            dur = r.uniform(0.05, 0.18)
            m = int(dur * SR)
            x = np.arange(m) / SR
            sweep = f0 * (1 + r.uniform(-0.35, 0.35) * x / dur)
            ph = 2 * np.pi * np.cumsum(sweep) / SR
            e = np.sin(np.pi * x / dur) ** 2
            s = (np.sin(ph) + 0.2 * np.sin(2 * ph)) * e * amp
            i = int(tt * SR)
            if i + m < n:
                out[:, i:i + m] += pan2(s.astype(np.float32), pn)
            tt += dur + r.uniform(0.03, 0.12)
        tpos = tt + r.exponential(2.5)
    # a hint of forest reverb: short diffuse tail
    ir = (rng.standard_normal(int(0.35 * SR)) * np.exp(-np.arange(int(0.35 * SR)) / (0.08 * SR))).astype(np.float32)
    wet = signal.fftconvolve(out, ir[None, :] * 0.04, axes=-1)[:, :n].astype(np.float32)
    return norm(out + wet, 0.1)


def frog_gen(i0, i1):
    n = i1 - i0
    out = np.zeros((2, n), np.float32)
    r = np.random.default_rng(i0 + 11)
    for k in range(3):
        f = r.uniform(280, 700)
        tpos = r.uniform(0, 3)
        pn = r.uniform(-0.9, 0.9)
        while tpos < n / SR - 1:
            dur = r.uniform(0.06, 0.15)
            m = int(dur * SR)
            x = np.arange(m) / SR
            s = np.sign(np.sin(2 * np.pi * f * x)) * 0.3 + np.sin(2 * np.pi * f * x)
            s = s * np.sin(np.pi * x / dur) * (1 + np.sin(2 * np.pi * 60 * x)) * 0.5
            i = int(tpos * SR)
            out[:, i:i + m] += pan2(s.astype(np.float32), pn)
            tpos += dur + (r.uniform(0.15, 0.3) if r.random() < 0.7 else r.exponential(3))
    return norm(lp(out, 2500), 0.1)


def forest_air_gen(i0, i1):
    n = i1 - i0
    return norm(lp(bp(pink(n), 60, 3000), 1500) * slow_audio(n, 0.1, 0.6, 1.0), 0.1)


# per-mood layer levels (dB; None = off)
MOOD = {
    #         cicada  cricket birds   frogs   air
    "day":   (-6,     None,   -9,     None,   -10),
    "dim":   (-11,    -16,    -15,    None,   -9),
    "dusk":  (-4,     -14,    -15,    -20,    -10),
    "night": (None,   -13,    None,   -15,    -13),
    "dawn":  (-14,    -18,    -8,     None,   -10),
}
LAYERS = ["cicada", "cricket", "birds", "frogs", "air"]
lev = {k: np.zeros(NC) for k in LAYERS}
for s in SHOTS:
    p, sl = P(s), seg(s["start"], s["end"])
    if s["kind"] in ("jungle", "river"):
        mood = p.get("mood", "dim")
        vals = list(MOOD.get(mood, MOOD["dim"]))
        if s["kind"] == "river":  # open water: less insect density, more air
            vals = [None if v is None else v - 4 for v in vals]
        if p.get("rain"):  # rain masks insects; keep a few if p.insects
            vals = [None if v is None else v - (4 if p.get("insects") else 12) for v in vals]
        if p.get("insects"):
            vals[1] = (vals[1] or -16) + 3
        for k, v in zip(LAYERS, vals):
            if v is not None:
                lev[k][sl] = db(v)
gens = {"cicada": cicada_gen, "cricket": cricket_gen, "birds": bird_gen,
        "frogs": frog_gen, "air": forest_air_gen}
for k in LAYERS:
    render(smooth(lev[k], 2.0), gens[k], k)

# ------------------------------------------------------------------- WATER
log("water")


def brook_gen(i0, i1, river=False):
    n = i1 - i0
    out = np.zeros((2, n), np.float32)
    r = np.random.default_rng(i0 + (99 if river else 3))
    rate = 45 if river else 110
    k = r.poisson(rate * n / SR)
    pos = r.integers(0, max(1, n - 5000), max(k, 1))
    for i in pos:
        f = r.uniform(300, 1300) if river else r.uniform(500, 2600)
        dur = r.uniform(0.006, 0.03)
        m = int(dur * 3 * SR)
        x = np.arange(m) / SR
        fr = f * (1 + 2.5 * x / (dur * 3))  # bubbles rise in pitch
        s = np.sin(2 * np.pi * np.cumsum(fr) / SR) * np.exp(-x / dur) * r.random() ** 1.5
        c = r.integers(0, 2)
        out[c, i:i + m] += s.astype(np.float32)
        out[1 - c, i:i + m] += 0.4 * s.astype(np.float32)
    bub = norm(out, 0.1)
    if river:
        flow = norm(lp(bp(pink(n), 80, 2000), 900), 0.1) * slow_audio(n, 0.12, 0.6, 1.0)
        res = flow * 1.0 + bub * 0.45
    else:
        hiss = norm(bp(noise(n), 500, 5000), 0.1) * slow_audio(n, 6.0, 0.4, 1.0)
        res = bub * 1.0 + hiss * 0.35
    return norm(res, 0.1)


brook = env_where(lambda s: (s["kind"] == "jungle" and P(s).get("water")) and db(-5), fade=2.0)
render(brook, lambda a, b: brook_gen(a, b, False), "brook")
riv = env_where(lambda s: s["kind"] == "river" and (db(-6) if P(s).get("narrow") else db(-4)), fade=2.0)
render(riv, lambda a, b: brook_gen(a, b, True), "river")
# a whisper of water under the 'stream' infographics
strm = env_where(lambda s: s["kind"] == "stream" and db(-16), fade=2.0)
render(strm, lambda a, b: brook_gen(a, b, False), "stream info")

# ----------------------------------------------------------------- THUNDER
log("thunder")


def thunder(t0, strength=1.0, muffled=False, big=False, seed=0):
    r = np.random.default_rng(seed)
    L = 11.0 if big else r.uniform(5.5, 7.5)
    n = int(L * SR)
    t = np.arange(n) / SR
    # crack: very fast attack, short bright burst with a couple of re-strikes
    crack = np.zeros((2, n), np.float32)
    for k in range(3 if big else 2):
        off = int((k * r.uniform(0.03, 0.09)) * SR)
        m = int(0.4 * SR)
        x = np.arange(m) / SR
        e = (1 - np.exp(-x / 0.002)) * np.exp(-x / (0.05 + 0.03 * k))
        b = hp(noise(m), 250, 2) * e.astype(np.float32) * (0.8 ** k)
        crack[:, off:off + m] += b
    crack = norm(crack, 0.1) * 0.8
    # rumble: low brown noise with rolling bumps decaying over seconds
    rum = lp(brown(n), 160 if not big else 120, 4)
    bumps = np.zeros(n)
    nb = 9 if big else 6
    for k in range(nb):
        c = r.uniform(0.1, L * 0.6)
        w = r.uniform(0.3, 1.2)
        bumps += r.uniform(0.4, 1.0) * np.exp(-((t - c) / w) ** 2)
    renv = (1 - np.exp(-t / 0.12)) * np.exp(-t / (L * 0.28)) * (0.6 + bumps)
    rum = norm(rum, 0.1) * renv.astype(np.float32) * 1.6
    mid = norm(bp(noise(n), 120, 700), 0.1) * (np.exp(-t / 0.9) * (1 - np.exp(-t / 0.02))).astype(np.float32) * 0.7
    out = crack + rum + mid
    if big:  # break-up: low boom + tearing metal
        boom = np.sin(2 * np.pi * np.cumsum(55 * np.exp(-t / 1.2) + 28) / SR) * np.exp(-t / 1.6) * (1 - np.exp(-t / 0.01))
        out += norm(np.stack([boom, boom]).astype(np.float32), 0.1) * 1.4
        m = int(2.2 * SR)
        x = np.arange(m) / SR
        tear = bp(noise(m), 900, 4200, 2) * (slow_audio(m, 18, 0, 1) ** 3) * np.exp(-x / 0.8).astype(np.float32)
        out[:, int(0.05 * SR):int(0.05 * SR) + m] += norm(tear, 0.1) * 0.6
    if muffled:
        out = lp(out, 1800, 2)
    p = r.uniform(-0.5, 0.5)
    out[0] *= np.cos((p + 1) * np.pi / 4) * 1.414
    out[1] *= np.sin((p + 1) * np.pi / 4) * 1.414
    i0 = int(t0 * SR)
    i1 = min(N, i0 + n)
    BED[:, i0:i1] += out[:, : i1 - i0] * strength


window_ranges = [(s["start"], s["end"]) for s in shots_of("window")]
for k, ft in enumerate(FLASHES):
    inwin = any(a <= ft < b for a, b in window_ranges)
    close_to_breakup = any(abs(ft - b) < 0.2 for b in BREAKUP)
    thunder(ft, strength=db(-1.5 if inwin else -3.0), muffled=inwin, seed=1000 + k)
    log(f"  thunder at {ft:.2f}{' (cabin, muffled)' if inwin else ''}")
for k, bt in enumerate(BREAKUP):
    thunder(bt, strength=db(-3.5), big=True, seed=2000 + k)
    log(f"  break-up at {bt:.2f}")

# ------------------------------------------------------- BLACK = silence
log("black / master envelope")
mask = np.ones(NC)
for a, b in BLACK:
    mask[seg(a, b)] = 0.0
# fast fade into the silence, slow return out of it
m2 = np.ones(NC)
for a, b in BLACK:
    ia, ib = int(a * CR), int(b * CR)
    fin = int(0.35 * CR)
    fout = int(2.5 * CR)
    m2[ia - fin:ia] = np.linspace(1, 0, fin) ** 2
    m2[ia:ib] = 0.0
    m2[ib:ib + fout] = np.linspace(0, 1, fout) ** 2
# end: fade out over the last seconds of the end card
fo = int(3.0 * CR)
m2[NC - fo - 2:] = np.minimum(m2[NC - fo - 2:], np.linspace(1, 0, fo + 2) ** 1.5)
# fade-in at the very start
fi = int(1.0 * CR)
m2[:fi] = np.minimum(m2[:fi], np.linspace(0, 1, fi))
BED *= ctrl_to_audio(m2, 0, N)
# kill any thunder tail ringing into black hard
for a, b in BLACK:
    BED[:, int(a * SR):int(b * SR)] = 0.0

# gentle bus processing: remove sub-rumble below 28 Hz, tame >12k
BED = hp(BED, 28, 2)
BED = lp(BED, 13000, 2)


# ---------------------------------------------------------------- loudness
def kweight(x):
    # BS.1770 K-weighting at 48 kHz
    b1 = [1.53512485958697, -2.69169618940638, 1.19839281085285]
    a1 = [1.0, -1.69065929318241, 0.73248077421585]
    b2 = [1.0, -2.0, 1.0]
    a2 = [1.0, -1.99004745483398, 0.99007225036621]
    y = signal.lfilter(b1, a1, x, axis=-1)
    return signal.lfilter(b2, a2, y, axis=-1)


def block_power(x, blk=0.4, hop=0.1):
    """mean-square (summed channels) of K-weighted signal in 400 ms blocks."""
    y = kweight(x.astype(np.float64))
    p = (y ** 2).sum(0)
    c = np.concatenate([[0], np.cumsum(p)])
    B, H = int(blk * SR), int(hop * SR)
    st = np.arange(0, len(p) - B, H)
    return (c[st + B] - c[st]) / B, st / SR


def lufs_from_blocks(ms):
    l = -0.691 + 10 * np.log10(ms + 1e-20)
    g = ms[l > -70]
    if not len(g):
        return -np.inf
    rel = -0.691 + 10 * np.log10(g.mean()) - 10
    g2 = g[(-0.691 + 10 * np.log10(g)) > rel]
    return -0.691 + 10 * np.log10(g2.mean())


# ------------------------------------------------------------------- voice
log("loading voice")
raw = subprocess.run(["ffmpeg", "-v", "error", "-i", args.voice, "-af",
                      "aresample=48000:resampler=soxr:precision=28", "-ac", "1",
                      "-f", "f32le", "-"], capture_output=True, check=True).stdout
V = np.frombuffer(raw, np.float32).copy()
V = np.pad(V, (0, max(0, N - len(V))))[:N]
VS = np.stack([V, V])  # centred: identical in both channels

vms, vt = block_power(VS)
bms, bt = block_power(BED)
v_lufs = lufs_from_blocks(vms)

# calibrate: median short-term (3 s) bed loudness over "ordinary" shots
def short_term(ms, hop=0.1, win=3.0):
    k = int(round((win - 0.4) / hop)) + 1  # 400 ms blocks, hop 100 ms -> ~3 s window
    return np.convolve(ms, np.ones(k) / k, mode="same")


bst = -0.691 + 10 * np.log10(short_term(bms) + 1e-20)
ordinary = np.zeros(len(bt), bool)
for s in SHOTS:
    if s["kind"] in ("jungle", "river", "aerial") or (s["kind"] == "sky" and P(s).get("storm", 0) == 0):
        if s["start"] > 290 and s["start"] < 320:
            continue
        ordinary |= (bt >= s["start"] + 1) & (bt < s["end"] - 1)
cur = float(np.median(bst[ordinary]))
target = v_lufs - args.bed_below_voice
gain_db = target - cur
BED *= db(gain_db)
log(f"voice (stereo-centred) integrated {v_lufs:.2f} LUFS; bed ordinary median {cur:.2f} -> {target:.2f} (gain {gain_db:+.2f} dB)")

sf.write(os.path.join(args.out, "bed.wav"), BED.T, SR, subtype="PCM_24")
log("wrote bed.wav")

# --------------------------------------------------------------- ducking
# voice envelope (10 ms frames), attack 40 ms, release 450 ms; duck up to -3.5 dB
fr = SR // 100
nf = N // fr
ve = np.sqrt((V[: nf * fr].reshape(nf, fr) ** 2).mean(1) + 1e-12)
vdb = 20 * np.log10(ve)
act = np.clip((vdb + 45) / 15, 0, 1)  # 0 at -45 dBFS, 1 at -30 dBFS and above
sm = np.zeros_like(act)
aa, ar = np.exp(-1 / 4), np.exp(-1 / 45)
s_ = 0.0
for i, a in enumerate(act):
    s_ = (aa if a > s_ else ar) * s_ + (1 - (aa if a > s_ else ar)) * a
    sm[i] = s_
duck_db = -3.5 * sm
duck = np.interp(np.arange(N) / fr, np.arange(nf), db(duck_db)).astype(np.float32)
MIX = VS + BED * duck

# pre-gain to ~-14 LUFS, then limiter + two-pass linear loudnorm in ffmpeg
mms, _ = block_power(MIX)
m_lufs = lufs_from_blocks(mms)
pre = db(-14.0 - m_lufs)
MIX *= pre
log(f"raw mix {m_lufs:.2f} LUFS, pre-gain {20*np.log10(pre):+.2f} dB")
pre_path = os.path.join(SCRATCH, "out", "_premix.wav")
sf.write(pre_path, MIX.T, SR, subtype="FLOAT")
del MIX

lim_path = os.path.join(SCRATCH, "out", "_limited.wav")
subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", pre_path, "-af",
                "aresample=192000,alimiter=limit=0.79:attack=2:release=80:level=false,aresample=48000",
                "-c:a", "pcm_f32le", lim_path], check=True)

target_args = "I=-14:TP=-1.5:LRA=20"
r1 = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", lim_path, "-af",
                     f"loudnorm={target_args}:print_format=json", "-f", "null", "-"],
                    capture_output=True, text=True)
js = r1.stderr[r1.stderr.rfind("{"): r1.stderr.rfind("}") + 1]
m = json.loads(js)
log("loudnorm pass 1:", m)
ln = (f"loudnorm={target_args}:linear=true:measured_I={m['input_i']}:measured_TP={m['input_tp']}"
      f":measured_LRA={m['input_lra']}:measured_thresh={m['input_thresh']}:offset={m['target_offset']}"
      ":print_format=json")
mix_path = os.path.join(args.out, "mix.wav")
r2 = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-y", "-i", lim_path, "-af", ln,
                     "-ar", "48000", "-c:a", "pcm_s24le", mix_path], capture_output=True, text=True)
js2 = r2.stderr[r2.stderr.rfind("{"): r2.stderr.rfind("}") + 1]
m2j = json.loads(js2)
log("loudnorm pass 2:", {k: m2j[k] for k in ("output_i", "output_tp", "output_lra", "normalization_type")})
os.remove(pre_path)
os.remove(lim_path)
log("wrote", mix_path)
