"""Align the script to the Whisper transcript -> per-word and per-sentence timings."""
import json, re, difflib, sys, os
HERE = os.path.dirname(os.path.abspath(__file__))
T = json.load(open(os.path.join(HERE, "transcript.json")))
script = open(os.path.join(HERE, "..", "scripts", "juliane-koepcke", "03_final_script.md")).read()

def norm(x): return re.sub(r"[^a-z0-9']", "", x.lower())
NUM = {"1971":"nineteen seventy one","17":"seventeen","3":"three","000":"thousand","91":"ninety one",
       "11":"eleven","1954":"nineteen fifty four","1968":"nineteen sixty eight","23rd":"twenty third",
       "508":"five oh eight","92":"ninety two","86":"eighty six","19":"nineteen","12":"twelfth",
       "1972":"nineteen seventy two","14":"fourteen","1998":"nineteen ninety eight","2011":"two thousand eleven",
       "dr":"doctor"}
# heard tokens with times
H = []
for s in T:
    for st, en, w, p in s["words"]:
        pieces = [x for x in w.replace("-", " ").split() if norm(x)]
        exp = []
        for x in pieces:
            n = norm(x)
            exp += NUM.get(n, n).split()
        if not exp: continue
        d = (en - st) / len(exp)
        for i, e in enumerate(exp):
            H.append((e, st + i * d, st + (i + 1) * d))
# reference tokens, keep original text + scene ids + sentence ids
R = []  # (norm, orig, scene, para)
scene = 0; para = 0
for line in script.splitlines():
    m = re.match(r"\[SCENE (\d+)\]", line.strip())
    if m: scene = int(m.group(1)); continue
    if not line.strip(): continue
    para += 1
    for w in line.split():
        parts = [p for p in w.replace("-", " ").split() if norm(p)]
        for j, p in enumerate(parts):
            R.append([norm(p), w if j == len(parts) - 1 else "", scene, para])
# merge hyphen parts: orig only on last part; we keep display via orig words
sm = difflib.SequenceMatcher(None, [r[0] for r in R], [h[0] for h in H], autojunk=False)
times = [None] * len(R)
for op, a1, a2, b1, b2 in sm.get_opcodes():
    if op == "equal" or (op == "replace" and a2 - a1 == b2 - b1):
        for k in range(a2 - a1): times[a1 + k] = (H[b1 + k][1], H[b1 + k][2])
    elif op == "replace" and b2 > b1:
        t0, t1 = H[b1][1], H[b2 - 1][2]
        n = a2 - a1
        for k in range(n): times[a1 + k] = (t0 + (t1 - t0) * k / n, t0 + (t1 - t0) * (k + 1) / n)
# fill gaps by interpolation
for i in range(len(times)):
    if times[i] is None:
        j = i
        while j < len(times) and times[j] is None: j += 1
        prev = times[i - 1][1] if i > 0 else 0
        nxt = times[j][0] if j < len(times) else prev + 0.3
        n = j - i
        for k in range(n): times[i + k] = (prev + (nxt - prev) * k / n, prev + (nxt - prev) * (k + 1) / n)
words = [{"w": R[i][1], "n": R[i][0], "scene": R[i][2], "para": R[i][3], "t0": round(times[i][0], 3), "t1": round(times[i][1], 3)} for i in range(len(R))]
json.dump(words, open(os.path.join(HERE, "words.json"), "w"))
scenes = {}
for w in words: scenes.setdefault(w["scene"], w["t0"])
print("scene starts:", {k: f"{int(v//60)}:{v%60:05.2f}" for k, v in scenes.items()})
print("end:", words[-1]["t1"])
