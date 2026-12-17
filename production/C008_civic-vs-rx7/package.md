# C008 — The Civic America wasn't allowed to buy: Civic Type R (EK9) vs RX-7 (FD) (real-car spec story)
Pitch Q1 (2026-12-15). Trend fit: reports/2026-12-17_trends.md (JDM names + "which would you choose" polls).
Hook type: `paradox`. Real story with sources (no "FICTIONAL STORY" note). Look: real PBR cars.
QA: `node render/qa.mjs` PASS (58.73 s, 1080×1920, −14.2 LUFS); qa_cars.jpg and qa_sheet.jpg checked by eye
(both cars nose-first; fixed during QA: tunnel/city scenes hid the cars, hook crossed a hero switch, near-side highway trees
blacked out profile frames → engine now skips near-side trees on `highway`).

## Module 7
1. Title: America got this car for 3 years. The other? Never.
2. Hook (spoken, 5.7 s, over the "road bends" frame with both cars): "America got this car for only three years. The other one? It never came at all."
3. Structure: 1997, 2 a.m., empty highway → you: Civic Type R (1.6 I4, no turbo, 185 PS, ~2,300 lb) → RX-7 pulls up (1.3 L rotary,
   twin-turbo, 255 hp US rating, ~500 lb heavier) → on a straight the Mazda walks away → "but this road doesn't stay straight"
   → twist: RX-7 sold new in the US only MY 1993–95; Civic Type R not until 2017 → poll "Rotary or VTEC?".
4. Length: 58.7 s (hook 5.7 s + pad + VO 52.5 s). Above the 45–55 s target (accepted, noted).
5. Visuals: profile shots on `highway`/`bridge` at night, Civic hero + RX-7 as second car (chaser), count-up stats, engine icons, VS card.
   On-screen attribution: "HONDA RATING" (185 PS), "MAZDA · US RATING" (255 HP), "FIRST SOLD IN THE US: 2017 · HONDA".
6. CTA: "Rotary, or VTEC? Tell me in the comments." + VS card "COMMENT BELOW".
7. Audio: voice ElevenLabs "Arthur – Energetic American Male Narrator" (TtRFBnwQdH1k01vR0hMz, eleven_v4); pauses compressed
   (silenceremove 0.22 s) + atempo 1.06. Music eleven_music_v2_5 (Whisper: only a 🎵 marker, no lyrics). Mix −14.2 LUFS.
8. Caption/description: `caption.txt` (+ TikTok hashtags #hondacivic #typer #rx7 #mazda #rotary #vtec #jdm #carsoftiktok);
   YouTube: `youtube_post.txt`.
9. Production time: one morning session (2 new models + engine fix).

## Module 14 — ElevenLabs
- Text: `voiceover_elevenlabs.txt` (with tags), clean text: `voiceover_clean.txt`.
- Voice settings: model defaults (eleven_v4), tags [tense] (hook), [dramatic pause].
- Pronunciation: numbers written as words ("one-point-six-liter", "nineteen ninety-seven"); "RX-7", "VTEC" read correctly.
- Duration: hook 5.68 s; body 56.24 s raw → 52.48 s.
- Credits (ElevenLabs reported, MCP prices): hook ≈43, body ≈415, music ≈450 → ≈908.
- CapCut on iPad: not needed (fully rendered); for manual edits import C008.mp4.

## Facts and Sources
All facts below come from WebSearch result snippets (2026-12-17); primary pages were not opened in full.

| Claim in video | Value used | Source |
|---|---|---|
| Civic Type R EK9 engine / power | 1.6 L B16B, 185 PS (182 bhp) | Wikipedia "Honda Civic Type R" (https://en.wikipedia.org/wiki/Honda_Civic_Type_R) |
| EK9 launched 1997, Japan | 1997 | Wikipedia (same); fastestlaps.com (origin Japan) |
| EK9 weight | ~1,050 kg ≈ 2,300 lb (sources 1,040–1,073 kg) | auto-data.net EK9 1.6 185hp; fastestlaps.com; goo-net-exchange |
| First Civic Type R for America | 2017 (on sale June 2017) | Honda News "First-ever Civic Type R for America goes on sale tomorrow" (hondanews.com) |
| RX-7 FD engine | 1.3 L 13B-REW sequential twin-turbo rotary | Wikipedia "Mazda RX-7"; supercars.net |
| RX-7 FD US power | 255 hp | KBB 1994 RX-7 specs; Wikipedia |
| RX-7 FD sold new in US | model years 1993–1995 | Wikipedia "Mazda RX-7" |
| RX-7 FD weight | ~2,840 lb (sources 2,789–2,866 lb) | KBB / consumerguide / auto-data snippets |
| "About 70 more horsepower", "about 500 lb heavier" | 255 − 185 ≈ 70; 2,840 − 2,300 ≈ 540 | computed from the rows above |
Not claimed: who wins in corners (left as the viewer's poll).
