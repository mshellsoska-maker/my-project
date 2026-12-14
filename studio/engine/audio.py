#!/usr/bin/env python3
"""Voiceover / Sound Design / Video Editor agent tools.

  audio.py envelope <projectDir>        VO -> per-frame mouth envelope (lip-sync) build/envelope.json
  audio.py sfxlib                       synthesize the free procedural SFX library into engine/sfx_lib/*.wav
  audio.py mix <projectDir>             VO + SFX (timeline) + music (ducked) -> build/mix.wav, loudness -14 LUFS
  audio.py mux <projectDir>             build/video_noaudio.mp4 + build/mix.wav -> build/final.mp4 (H.264 + AAC)

All procedural sounds are generated here from math, so they carry no third-party rights.
"""
import json, subprocess, sys, wave
from pathlib import Path
import numpy as np

SR = 44100
HERE = Path(__file__).resolve().parent
LIB = HERE / "sfx_lib"


def load_audio(path, sr=SR):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-f", "f32le", "-ac", "1", "-ar", str(sr), "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).copy()


def save_wav(path, x, sr=SR):
    x = np.clip(x, -1, 1)
    if x.ndim == 1:
        x = np.stack([x, x], 1)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(sr)
        w.writeframes((x * 32767).astype("<i2").tobytes())


# ---------------- lip-sync envelope ----------------
def envelope(pdir, fps=30):
    p = Path(pdir)
    proj = json.loads((p / "project.json").read_text())
    x = load_audio(p / proj["audio"]["vo"])
    off = proj["audio"].get("vo_offset", 0.0)
    hop = SR // fps
    n = int(proj["duration"] * fps) + 1
    v = np.zeros(n)
    for i in range(n):
        s = int((i / fps - off) * SR)
        if 0 <= s < len(x):
            seg = x[s:s + hop]
            v[i] = np.sqrt(np.mean(seg ** 2)) if len(seg) else 0
    v = v / (np.percentile(v[v > 0], 95) if (v > 0).any() else 1)
    v = np.clip((v - 0.12) / 0.88, 0, 1)
    sm = np.convolve(v, [0.25, 0.5, 0.25], mode="same")
    (p / "build").mkdir(exist_ok=True)
    (p / "build" / "envelope.json").write_text(json.dumps({"fps": fps, "v": [round(float(a), 3) for a in sm]}))
    print("envelope frames:", n)


# ---------------- procedural SFX ----------------
def _t(d): return np.linspace(0, d, int(SR * d), endpoint=False)
def _env(d, a=0.005, r=None):
    t = _t(d); r = r or d
    return np.minimum(1, t / a) * np.exp(-t / (r / 5))
def _noise(d, seed=0): return np.random.default_rng(seed).standard_normal(int(SR * d))
def _lp(x, cutoff):
    a = np.exp(-2 * np.pi * cutoff / SR); y = np.zeros_like(x); s = 0.0
    for i, v in enumerate(x):
        s = (1 - a) * v + a * s; y[i] = s
    return y
def _bp_sweep(x, f0, f1):
    # cheap swept band: lowpass(f) - lowpass(f/2), cutoff interpolated per block
    out = np.zeros_like(x); blk = 512
    for b in range(0, len(x), blk):
        k = b / len(x); f = f0 * (f1 / f0) ** k
        seg = x[max(0, b - 2048):b + blk]
        y = _lp(seg, f) - _lp(seg, f / 2)
        out[b:b + blk] = y[-len(x[b:b + blk]):]
    return out


def synth_library():
    LIB.mkdir(exist_ok=True)
    S = {}
    t = _t(0.6); w = np.sin(np.pi * t / 0.6) ** 2
    S["whoosh"] = _bp_sweep(_noise(0.6, 1), 300, 3500) * w * 3
    t = _t(0.18); S["pop"] = np.sin(2 * np.pi * (300 + 900 * np.exp(-t * 30)) * t) * _env(0.18, 0.002, 0.12)
    S["click"] = _noise(0.03, 2) * _env(0.03, 0.0005, 0.02) * 0.8
    t = _t(0.9); S["ding"] = (np.sin(2 * np.pi * 1318 * t) + 0.6 * np.sin(2 * np.pi * 1975 * t) + .3 * np.sin(2 * np.pi * 2637 * t)) * _env(0.9, 0.002, 0.8) * 0.45
    t = _t(0.5); S["thump"] = np.sin(2 * np.pi * (45 + 60 * np.exp(-t * 18)) * t) * _env(0.5, 0.002, 0.45) * 1.2
    t = _t(0.9); hb = np.zeros_like(t)
    for st in (0.0, 0.28):
        tt = np.clip(t - st, 0, None); hb += np.sin(2 * np.pi * 55 * tt) * np.exp(-tt * 18) * (t >= st)
    S["heartbeat"] = hb * 1.4
    t = _t(2.0); S["riser"] = (_bp_sweep(_noise(2.0, 3), 200, 6000) * 2 + 0.3 * np.sin(2 * np.pi * (200 + 600 * t / 2) * t)) * (t / 2) ** 2
    t = _t(1.2); S["impact"] = (np.sin(2 * np.pi * (38 + 80 * np.exp(-t * 10)) * t) * 1.3 + _lp(_noise(1.2, 4), 900) * 2) * _env(1.2, 0.002, 1.1)
    t = _t(0.05); S["tick"] = np.sin(2 * np.pi * 2400 * t) * _env(0.05, 0.0005, 0.03) * 0.5
    t = _t(0.35); S["swipe"] = _bp_sweep(_noise(0.35, 5), 2500, 600) * np.sin(np.pi * t / 0.35) * 2.5
    t = _t(0.6); vib = np.sign(np.sin(2 * np.pi * 160 * t)) * 0.25 * (np.sin(2 * np.pi * 4 * t) > 0)
    S["vibrate"] = _lp(vib, 400) * 2
    t = _t(1.4); ring = np.sin(2 * np.pi * 880 * t) * (np.sin(2 * np.pi * 20 * t) > 0)
    S["phone_ring"] = ring * (t < 1.0) * 0.35
    t = _t(0.25); S["error"] = (np.sin(2 * np.pi * 220 * t) + np.sin(2 * np.pi * 233 * t)) * _env(0.25, 0.003, 0.2) * 0.4
    t = _t(0.7); S["cash"] = (np.sin(2 * np.pi * 2093 * t) + np.sin(2 * np.pi * 2637 * t)) * _env(0.7, 0.001, 0.5) * 0.35 + _noise(0.7, 6) * _env(0.7, 0.001, 0.05) * 0.3
    for k, v in S.items():
        v = v / (np.max(np.abs(v)) + 1e-9) * 0.9
        save_wav(LIB / f"{k}.wav", v)
    print("sfx:", ", ".join(sorted(S)))


# ---------------- procedural music (ambient pad) ----------------
NOTE = {n: i for i, n in enumerate("C C# D D# E F F# G G# A A# B".split())}
def chord_freqs(name):
    root = name.rstrip("m"); minor = name.endswith("m")
    r = NOTE[root]; iv = [0, 3, 7, 12] if minor else [0, 4, 7, 12]
    return [220 * 2 ** ((r - 9 + i) / 12) for i in iv]


def pad(duration, chords=("Am", "F", "C", "G"), bar=4.0, gain=0.22, seed=0):
    n = int(SR * duration); t = np.arange(n) / SR; out = np.zeros(n)
    rng = np.random.default_rng(seed)
    for i in range(int(np.ceil(duration / bar))):
        f = chord_freqs(chords[i % len(chords)])
        s0, s1 = int(i * bar * SR), min(n, int((i + 1) * bar * SR + SR))
        tt = t[s0:s1] - i * bar
        env = np.minimum(1, tt / 1.2) * np.minimum(1, np.maximum(0, (bar + 1 - tt) / 1.2))
        for fr in f:
            for det in (-0.25, 0.25):
                ph = rng.random() * 6.28
                out[s0:s1] += np.sin(2 * np.pi * (fr + det) * tt + ph) * env * 0.12
            out[s0:s1] += np.sin(2 * np.pi * fr / 2 * tt) * env * 0.05
    # gentle pluck melody on chord tones every half bar
    for j in range(int(duration / (bar / 2))):
        fr = chord_freqs(chords[int(j / 2) % len(chords)])[rng.integers(0, 3)] * 2
        s0 = int(j * bar / 2 * SR); d = min(n - s0, int(1.6 * SR))
        if d <= 0: break
        tt = np.arange(d) / SR
        out[s0:s0 + d] += np.sin(2 * np.pi * fr * tt) * np.exp(-tt * 2.5) * 0.08
    return _lp(out, 3500) * gain / (np.max(np.abs(out)) + 1e-9) * 4


# ---------------- mix & mux ----------------
def mix(pdir):
    p = Path(pdir); proj = json.loads((p / "project.json").read_text())
    dur = proj["duration"]; n = int(SR * dur); a = proj["audio"]
    vo = np.zeros(n)
    x = load_audio(p / a["vo"]); off = int(a.get("vo_offset", 0) * SR)
    vo[off:off + len(x)] = x[: max(0, n - off)]
    fx = np.zeros(n)
    for ev in a.get("sfx", []):
        src = p / ev["file"] if "file" in ev else LIB / f"{ev['name']}.wav"
        s = load_audio(src) * 10 ** (ev.get("gain", -8) / 20)
        i = int(ev["t"] * SR); fx[i:i + len(s)] += s[: max(0, n - i)]
    mus = np.zeros(n)
    m = a.get("music")
    if m:
        if m.get("file"):
            mm = load_audio(p / m["file"]); mus[: min(n, len(mm))] = mm[:n]
        else:
            mus = pad(dur, tuple(m.get("chords", ("Am", "F", "C", "G"))), m.get("bar", 4.0))[:n]
        mus *= 10 ** (m.get("gain", -16) / 20)
        # ducking: follow VO envelope
        hop = 1024; env = np.array([np.sqrt(np.mean(vo[i:i + hop] ** 2)) for i in range(0, n, hop)])
        env = np.convolve(env, np.ones(8) / 8, mode="same"); env = env / (env.max() + 1e-9)
        duck = 1 - 0.55 * np.clip(env * 3, 0, 1)
        mus *= np.repeat(duck, hop)[:n]
        fade = int(1.5 * SR); mus[-fade:] *= np.linspace(1, 0, fade); mus[:int(.3 * SR)] *= np.linspace(0, 1, int(.3 * SR))
    out = vo + fx + mus
    out = out / (np.max(np.abs(out)) + 1e-9) * 0.95
    (p / "build").mkdir(exist_ok=True)
    tmp = p / "build" / "mix_raw.wav"; save_wav(tmp, out)
    # loudness normalisation to platform target (-14 LUFS, -1 dBTP)
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(tmp), "-af", "loudnorm=I=-14:TP=-1.5:LRA=11,alimiter=limit=0.79:attack=2:release=50:level=disabled", "-ar", str(SR), str(p / "build" / "mix.wav")], check=True)
    tmp.unlink()
    print("mix ok", dur, "s")


def mux(pdir):
    p = Path(pdir) / "build"
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(p / "video_noaudio.mp4"), "-i", str(p / "mix.wav"),
                    "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
                    "-shortest", str(p / "final.mp4")], check=True)
    print("final:", p / "final.mp4")


if __name__ == "__main__":
    cmd = sys.argv[1]
    {"envelope": lambda: envelope(sys.argv[2]), "sfxlib": synth_library, "mix": lambda: mix(sys.argv[2]), "mux": lambda: mux(sys.argv[2])}[cmd]()
