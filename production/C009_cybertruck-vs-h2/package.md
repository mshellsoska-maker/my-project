# C009 — Heavier than a Hummer: Hummer H2 (2006) vs Tesla Cybertruck Cyberbeast (real-car spec story)

Pitch: Q4 (reports/2026-12-15_pitch.md). Trend fit: reports/2026-12-18_trends.md (Cybertruck = most-commented car topic this week).
Format: real cars, "look": "real", profile shots on highway/bridge, env sunset, hud + info, ElevenLabs music bed, spoken cold-open hook, VS poll.
Hero: Hummer H2 (your truck). Rival: Cybertruck as a chaser (far lane, settles 7 m ahead so the tall H2 does not hide it; camera on the Cybertruck in its scenes).
Not fictional (real specs); the road-trip situation is a second-person "imagine" frame. hook_type: paradox.

## Module 7
1. Hook (spoken, 6.7 s after 1.12× tempo): "The Hummer H2 was so heavy, it skipped the government's gas mileage test. This electric truck? Even heavier."
   Note: longer than the 3–5 s target (7.47 s raw). Accepted; next time write a ≤12-word hook.
2. Story: 2006, you in an H2 (6.0 V8, ~6,400 lb; no EPA MPG rating) → today a Cyberbeast pulls up (tri-motor, 845 hp, 0-60 2.6 s per Tesla)
   → "so it's lighter, right?" → twist: Tesla's own manual ~6,860 lb, ~460 lb heavier → the giant is now the lighter truck → VS poll.
3. Length: 54.3 s (7.1 s cold open + 47.2 s body). Target 45–55 s ✓.
4. On-screen: HUD chip/year, head cards, engine cards (6.0 V8 / TRI-MOTOR), stats (≈6,400 LB, 845 HP, ≈6,860 LB), 0–60 timer (TESLA CLAIM),
   curb-weight bars, VS card. Manufacturer claims attributed on screen ("TESLA RATING", "TESLA CLAIM", "TESLA OWNER'S MANUAL").
5. Sound: music bed audio/music.mp3 (instrumental, Whisper heard no words), pass_by at "Next to you", hit at "Here's the twist", −14.5 LUFS.
6. Poll: "One road trip, coast to coast. One key. Hummer H2, or Cybertruck?"
7. Caption/description: caption.txt, youtube_post.txt. Cover: production/_brand/covers/C009_cover.png ("HEAVIER THAN A HUMMER").
8. Publishing: TikTok 2026-12-19 12:30 ET; YouTube per the ±24 h rule (automation/publish_buffer.md).
9. QA: node render/qa.mjs → PASS; qa_cars.jpg: both trucks nose-first; qa_sheet checked. Known minor: bridge pillars pass in front of the truck for a moment.

## Module 14 — ElevenLabs
- Voice: Arthur TtRFBnwQdH1k01vR0hMz, model eleven_v4, 1 take each. Tags: [tense] (hook), [dramatic pause] (twist).
- Texts: voiceover_elevenlabs.txt (with tags), voiceover_clean.txt (122 words, no tags).
- Pronunciation: numbers written as words ("sixty-four hundred", "two point six"); "Cyberbeast" read correctly.
- Post: body silenceremove (pauses ≤0.22 s) + atempo 1.06 → 47.15 s (raw 50.72 s); hook atempo 1.12 → 6.69 s (raw 7.47 s);
  hook_words.json = ElevenLabs word timings ÷ 1.12; words.json = Whisper small.en with merged numbers (6,400 / 0-60 / 2.6 / 6,860) and "Cyberbeast".
- Credits (as reported by the tool): hook ≈58, body ≈360, music ≈450 → ≈868.
- CapCut on iPad (manual fallback only): import C009.mp4 as is — audio is already mixed; no extra steps.

## Facts and Sources
| Claim | Value used | Source | How checked |
|---|---|---|---|
| Cyberbeast curb mass | ~6,860 lb (manual: 6,863 All Season / 6,898 All Terrain) | Tesla Cybertruck owner's manual, "Dimensions, Weights, and Cargo Capacity" https://www.tesla.com/OWNERSMANUAL/cybertruck/en_us/GUID-12A976DD-EB60-431B-AFF1-5A37E95006DB.html | WebSearch snippet (page not opened) |
| Cyberbeast power | 845 hp, tri-motor | Motor1 https://www.motor1.com/news/698731/tesla-cybertruck-horsepower-range-specs/ (Tesla figures) | WebSearch snippet |
| 0–60 mph | 2.6 s (Tesla claim; Car and Driver measured 2.6 s with rollout, InsideEVs 2.68 s) | Motor1; InsideEVs https://insideevs.com/news/708502/tesla-cybertruck-cyberbeast-quarter-mile-0-60-mph/ | WebSearch snippet |
| 2006 H2 curb weight | ~6,400 lb (2005–2007 listings; 2008+ listed 6,614 lb) | TrueCar 2006 specs https://www.truecar.com/hummer/h2/2006/specs/ ; AutoPadre 2006/2007 pages | WebSearch snippet |
| H2 engine | 6.0 L V8 | KBB / Cars.com 2003 specs; Wikipedia Hummer H2 | WebSearch snippet |
| No EPA MPG rating | GM not required to publish; pre-2011 EPA exempted GVWR > 8,500 lb (H2 GVWR 8,600 lb in listings) | Wikipedia https://en.wikipedia.org/wiki/Hummer_H2 ; Consumer Guide | WebSearch snippet |
| Difference | ~460 lb (6,863 − 6,400) → "almost five hundred pounds" | computed | — |
All facts come from search-result snippets; primary pages were not opened in this session.
