# Performance

## Graphics quality tiers (`apps/web/src/game/quality.ts`)
| | Low | Medium | High |
|---|---|---|---|
| Pixel ratio cap | 1× | 1.5× | 2× |
| Antialiasing | off | on | on |
| Sun shadows | off | 1024², PCF | 2048², soft PCF |
| Cars / walkers per chunk | 2 / 2 | 3 / 4 | 5 / 6 |
| Crowd (NPC, car) shadows | — | — | yes |
| Seasonal particles, UI glass blur | off | on | on |

**Auto** (the default) picks a tier per device:
- **Low** for software or old GPUs (SwiftShader, llvmpipe, Mali-4xx/T, Adreno ≤5xx, PowerVR SGX), ≤2 cores or ≤2 GB.
- **High** for modern GPUs (Apple, Adreno 6/7xx, Mali-G6x/G7x, Xclipse, desktop) with ≥6 cores and ≥4 GB.
- **Medium** for everything else.

After an 8 s warm-up, if the frame rate stays under 28 fps for 5 seconds in a row, Auto steps down one tier
and remembers it for this device. The player can pin a tier in Settings → Graphics quality.

## Built-in measurement
Settings → "Show FPS & performance" (or `?perf=1`) shows a live overlay with:
- fps and CPU time per frame (JS update + render submission);
- draw calls and triangles;
- live geometries and textures;
- chunks loaded;
- JS heap (Chromium only);
- time from world mount to the first chunk on screen;
- active tier and pixel ratio.

The same numbers are on `window.__perf` for automated checks.

## Budgets
- ≤ 60 draw calls per frame at default zoom. Static geometry is batched per chunk into ≤ 6 meshes.
- ≤ 150k triangles at default zoom.
- ≤ 2 ms of CPU per frame. Chunk geometry is built one chunk per frame.
- JS heap ≤ 100 MB.
- First download ≤ 450 KB gzip.

## Measured (2026-12-03, local stack)
Headless Chromium with SwiftShader (software GPU), Pixel 7 profile (412×915 CSS px), 4 chunks, noon, clear sky:

| Tier | fps | CPU ms/frame | draw calls | triangles | JS heap | world ready after mount |
|---|---|---|---|---|---|---|
| Low | 38 | 0.7 | 19 | 78k | 32 MB | 0.3 s |
| Medium | 7* | 0.9 | 17 | 38k | 58 MB | 0.7 s |
| High | 5* | 1.2 | 29 | 73k | 58 MB | 0.8 s |

\* SwiftShader rasterises on the CPU. Shadows and 1.5–2× pixel ratio (up to 5.3 M pixels) are far slower there
than on any phone GPU. That is why Auto chooses **Low** on it. The meaningful numbers here are the CPU time per frame
(≤ 1.2 ms), draw calls (≤ 29), triangles and memory. They are well inside the budgets. Real-device fps must be
read with the overlay on a phone. Triangle counts differ between rows because the tiers render
different chunks at the moment of capture.

Production bundle (gzip):
- JS: Three.js 129 KB, app 182 KB, React 15 KB;
- CSS: 11 KB;
- fonts: about 40–60 KB for the Latin + Cyrillic subsets actually used.

Total first load ≈ 390 KB.

## Known follow-ups
- Lazy-load secondary screens (market, social, catalog) to shrink the 182 KB app chunk.
- Instanced meshes for walkers if a chunk ever needs > 10 of them.

## Tunnels and building icons (2026-12-04)
- Mountain bands and tunnel portals are merged into each edge chunk's existing meshes: no new draw calls, no
  textures, a few hundred triangles per edge chunk.
- Building icons: one instanced draw call from a small canvas atlas; service icons fade out by zoom and are off on
  the Low tier.
