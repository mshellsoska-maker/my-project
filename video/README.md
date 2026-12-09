# Juliane Koepcke / LANSA 508: video build

Everything is generated from code: no stock footage, no samples.

| Step | Command | Output |
|---|---|---|
| Word timings (from Whisper transcript) | `python3 timing.py` | `words.json` |
| Shot list (each visual anchored to a phrase) | `./build_data.sh` | `shots.json`, `web/data.js` |
| Preview a shot / contact sheet | `node preview.js --shot 12 --t 3 --out a.png` · `node preview.js --sheet --out s.png` | PNG |
| Render frames (resumable, 30 s chunks) | `node render.js --out video_noaudio.mp4 --workers 4` | silent MP4 |
| Sound design + mix (-14 LUFS) | `<venv>/bin/python -I audio.py` | `mix.wav` |
| Mux | `ffmpeg -i video_noaudio.mp4 -i mix.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 256k out.mp4` | final MP4 |
| Thumbnail | `node thumbnail.js thumb.png` | 1920x1080 PNG |

Setup: `npm install` (map data + d3), Playwright/Chromium preinstalled, `node web/atlas.js` is generated:
`node -e "const fs=require('fs');fs.writeFileSync('web/atlas.js','window.ATLAS='+fs.readFileSync('node_modules/world-atlas/countries-50m.json','utf8')+';')"`.

Visual modules (`web/`): `core.js` (compositor, crossfades, captions, chapters, grain), `mod_sky.js` (sky, storm, cabin window),
`mod_nature.js` (jungle, river, canopy diagram), `mod_fall_map.js` (fall, aerial, map), `mod_info.js` (cards, quote, title, seats, plane, stream, timeline, book).

YouTube package: `youtube/` (description with chapters, sources and tags; English SRT; thumbnail).
