#!/usr/bin/env python3
"""Quality Control agent — automated technical checks (40 of 100 points).

The remaining 60 points are scored by the QC agent from sampled frames + transcript using the rubric
in studio/agents/AGENTS.md (story 15, animation 15, sync 10, consistency 10, compliance 10).
Usage: qc.py <final.mp4>  -> prints JSON with per-check pass/fail and technical score.
"""
import json, re, subprocess, sys


def run(cmd):
    return subprocess.run(cmd, capture_output=True, text=True).stderr + subprocess.run(cmd, capture_output=True, text=True).stdout


def probe(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", path], capture_output=True, text=True).stdout
    return json.loads(out)


def main(path):
    info = probe(path)
    v = next(s for s in info["streams"] if s["codec_type"] == "video")
    a = next((s for s in info["streams"] if s["codec_type"] == "audio"), None)
    dur = float(info["format"]["duration"])
    fps = eval(v["r_frame_rate"])
    checks = {
        "resolution_1080x1920": (v["width"], v["height"]) == (1080, 1920),
        "fps_>=30": fps >= 29.97,
        "codec_h264": v["codec_name"] == "h264",
        "audio_aac": bool(a) and a["codec_name"] == "aac",
        "duration_15_180s": 15 <= dur <= 180,
    }
    bd = subprocess.run(["ffmpeg", "-v", "info", "-i", path, "-vf", "blackdetect=d=0.4:pix_th=0.06", "-an", "-f", "null", "-"], capture_output=True, text=True).stderr
    blacks = re.findall(r"black_start:([\d.]+) black_end:([\d.]+)", bd)
    checks["no_black_gaps"] = len(blacks) == 0
    sd = subprocess.run(["ffmpeg", "-v", "info", "-i", path, "-af", "silencedetect=n=-45dB:d=1.2", "-vn", "-f", "null", "-"], capture_output=True, text=True).stderr
    silences = re.findall(r"silence_start: ([\d.]+)", sd)
    checks["no_long_silence"] = len(silences) == 0
    ln = subprocess.run(["ffmpeg", "-v", "info", "-i", path, "-af", "ebur128=peak=true", "-vn", "-f", "null", "-"], capture_output=True, text=True).stderr
    m = re.findall(r"I:\s+(-?[\d.]+) LUFS", ln); lufs = float(m[-1]) if m else None
    p = re.findall(r"Peak:\s+(-?[\d.]+) dBFS", ln); peak = float(p[-1]) if p else None
    checks["loudness_-16_to_-12_LUFS"] = lufs is not None and -16 <= lufs <= -12
    checks["true_peak_<=-0.5"] = peak is not None and peak <= -0.5
    score = round(40 * sum(checks.values()) / len(checks))
    res = {"file": path, "duration": round(dur, 2), "fps": fps, "lufs": lufs, "true_peak": peak,
           "black_segments": blacks, "silences": silences, "checks": checks, "technical_score_of_40": score}
    print(json.dumps(res, ensure_ascii=False, indent=1))
    return res


if __name__ == "__main__":
    main(sys.argv[1])
