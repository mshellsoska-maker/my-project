# Performance

## Graphics quality tiers (`apps/web/src/game/quality.ts`)
| | Low | Medium | High |
|---|---|---|---|
| Pixel ratio cap | 1× | 1.5× | 2× |
| Antialiasing | off | on | on |
| Sun shadows | off | 1024², PCF | 2048², soft PCF |
| Cars (of them buses) / walkers / cyclists per chunk | 3 (1) / 2 / 0 | 5 (1) / 4 / 1 | 7 (2) / 6 / 2 |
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

## Block decoration (2026-12-04)
- Fences, parked cars, terraces, containers, crops etc. (`game/three/decor.ts`) are baked into each chunk's existing
  batch and ground meshes: **no new draw calls, no textures**. Placement (`chunkDecor()`) runs once per chunk build.
- Cost by quality field `decor` (measured by building the 16 Nova City chunks with the real code, 2026-12-04):

  | Tier | `decor` | what is drawn | triangles per chunk (avg / max) |
  |---|---|---|---|
  | Low | 0 | flat marks only: driveways, paths, parking asphalt, paving inlays, loading bays | ~0.8k / 3.3k |
  | Medium | 1 | + fences, hedges, cars, trucks, sheds, trees, terraces, kiosks, containers, crops, lot fences | ~6.3k / 10k |
  | High | 2 | + mailboxes, garden beds, bike racks, ad pillars, extra pallets, scarecrows, lot grass tufts | ~8k / 11.6k |

  With 4–6 chunks on screen at default zoom that is roughly +25–40k triangles on Medium. Most of it is in fences,
  trees, parked cars and lot fences; models use bottom-less boxes and box wheels to stay cheap.
- Dev override for measurements: `?decor=0|1|2` (dev builds only).

## Facades and night lighting (2026-12-04)
- No new meshes or draw calls: facade details go into each chunk's existing solid / lit batches; light pools for
  shops and doors join the existing additive lamp-pool mesh (one per chunk, hidden on Low by `lightPools`).
- Night windows: the lit batch has one extra vertex attribute `aLight` (key, mode); `nightglow.ts` patches the
  lit material so the emissive comes from it. Per frame the CPU only sets three uniforms (lamps, window share by
  game hour, time); which windows are lit re-rolls on per-window 25–95 s clocks in the vertex shader.
- Back faces (-x/-z) get no windows any more (the isometric camera never sees them), which pays for part of the
  new detail.
- Cost by `facadeDetail` (all 42 building types, built with the real code): Low 0 → ~20k triangles in total,
  Medium 1 → ~28k, High 2 → ~31k, versus ~18k before. In a real view (21 buildings in 4 chunks) buildings cost
  ~10k (Low) / 13.6k (Medium) / 15k (High) triangles: about +6k on High. Sign icons use only boxes, cylinders
  and low-poly icosahedra (no tori or subdivided spheres).

## Streets and traffic (2026-12-04)
- Street furniture and parked cars are baked into each chunk's solid / lit / glass batches; sidewalk pavers, curbs
  and road paint go into the ground mesh. The only new mesh is the signal lenses: **+1 draw call per developed
  chunk**, one shared `ShaderMaterial` whose two uniforms (`sx`, `sy`) switch red/yellow/green; no textures.
- Triangles per developed chunk (measured with the real builders): furniture ~7k on High (signals 72, hydrant 60,
  bin 48, shelter 144, bench 48, newsbox 96, bike rack 72, parked car + meter ~96–130 each); newspaper boxes and
  bike racks are skipped below High and benches on Low. Ground: ~3.3k (two pavers + curb per sidewalk tile, bike
  lanes, bays, stop lines) instead of ~0.4k. In total about +10k per chunk on High, i.e. ~+40k at default zoom
  with 4 chunks in view. Parked cars use a lean 90-triangle model with box wheels.
- Ambient traffic: more cars (cheap: one mesh by day, the headlight mesh is hidden until lamps turn on),
  1–2 buses and 0–2 cyclists (one mesh each) per chunk; walker counts are unchanged (5 meshes each).
  At default zoom on High: 44–51 draw calls (budget 60).
- CPU: `updateMovers()` (signals, braking, queues, bus stops, pedestrian waits) is allocation-free and costs
  ~0.02 ms per frame for 30 movers (measured in the browser, 1000 iterations).
- Note: with facades and block decor from the same release, a full 4-chunk view on High first measured up to
  251k triangles, above the 150k budget. Fixed by camera-facing culling, see below.

## Camera-facing culling (2026-12-04)
The world camera is fixed (true isometric from +x +y +z, it never turns), so chunk geometry is baked with only the
faces the camera can see: `Builder.cull` (geo.ts) drops every triangle whose normal points away from the camera
(bottoms, the -x / -z sides of boxes, the back half of cylinders, cones and crowns). Only static chunk batches use
it; vehicles, characters, markers, interiors and catalog samples keep every face because they rotate.
The solid material casts shadows from both sides (`shadowSide: DoubleSide`), so shadow silhouettes stay whole
(compared on screenshots at noon and 18:00 on Medium: no visible difference). Runs of road tiles along a row are
merged into one quad (the road surface has one even colour now).

Per developed chunk (8 Nova City chunks, real builders): Low 30k → 18.7k, Medium 35.7k → ~22k, High 38.9k → ~24k.

Measured in the browser, SwiftShader, Pixel 7 viewport, summer 13:00, default zoom, at 5 spots including the
two densest (city hall plaza 26,26 and the 42,10 block). Main-pass triangles / draw calls:

| Tier | before | after |
|---|---|---|
| Low | 105–147k / 21–31 | 62–93k / 21–32 |
| Medium | 123–199k / 24–43 | 85–118k / 28–44 |
| High | 130–251k / 31–51 | 76–131k / 30–50 |

All three tiers are inside the 150k / 60-call budgets again. (three.js does not add the shadow pass to
`renderer.info`; it renders the same reduced geometry.)

## Landmarks: skyscrapers, villas, rides (2026-12-04)
- Baked into each chunk's existing solid / lit / glass batches (camera-facing culling applies), except the turning
  parts: every ferris wheel and carousel adds **one spinner mesh** (solid material, with its bulbs as a child mesh on
  the lit material), i.e. +2 draw calls per ride. Spinner geometry is not culled (it turns). `World3D` sets each
  spinner's rotation from the frame time once per frame (a loop over a short list, no allocations); spinner
  geometries are disposed with their chunk.
- Triangles per model with the real builders and culling (`facadeDetail` Low 0 / Medium 1 / High 2; spinner
  triangles after the `+`). For comparison: business_tower 434 / 510 / 528, cottage 139 / 249 / 369.

  | Model | Low | Medium | High |
  |---|---|---|---|
  | skyscraper v0 setbacks | 446 | 882 | 1002 |
  | skyscraper v1 crown + spire | 386 | 816 | 816 |
  | skyscraper v2 twisting slabs | 892 | 1274 | 1274 |
  | skyscraper v3 lit crown + helipad | 592 | 1048 | 1048 |
  | sky_residence v0–v3 | 522–862 | 916–1784 | 976–1924 |
  | villa (flat / gable) | 164 / 168 | 382 / 330 | 394 / 342 |
  | ferris_wheel | 160 + 1664 | 606 + 2312 | 606 + 2744 |
  | carousel | 52 + 908 | 52 + 1244 | 52 + 1532 |
  | roller_coaster | 1492 | 2162 | 3090 |

  Buildings of the densest new chunk (1:1: two downtown blocks + the amusement park, 22 buildings) cost 12.6k /
  20.4k / 23.2k triangles in total.
- Measured in the browser (SwiftShader, Pixel 7 viewport, summer 13:00, default zoom, 6 samples after loading) at
  the new districts — downtown 61,58 · 57,42 · 74,57, park 42,57, villas 9,57 — main-pass triangles / draw calls:
  Low 77–102k / 22–36, Medium 103–113k / 30–52, High 113–125k / 34–47 (budgets 150k / 60). A first version measured up to 178k on High; balconies on towers were slimmed (slab +
  rail), bulbs became octahedra, track segments and the coaster spine / inner wheel rings are tier-dependent.

## Rides, park visitors and the instanced crowd (2026-12-04)
- **Instanced crowd** (`Crowd`, `game/three/character.ts`): every ambient person (sidewalk walkers and park
  visitors) is drawn by 6 instanced meshes in total (body, head, hair, legs, arms, balloons), whatever their number.
  Before, each walker was 5 meshes (5 draw calls), up to 30 calls for six walkers on screen on High; at the
  amusement park High measured 60–69 calls before this change. Only people on screen are written to the instance
  buffers (a projection test per person), so off-screen people cost neither triangles nor vertices. A figure is
  216 triangles (240 with long hair), a balloon 104. Capacity 240 people / 64 balloons, allocated once.
- **Coaster trains**: one instanced mesh per coaster (all cars of all trains, +1 draw call); 136 triangles per
  car × 3 cars × 1 train (Low) or 2 trains (Medium/High) = 408 / 816 triangles. Removing the baked trains saved
  96 / 196 / 196 static triangles (the coaster is now 1396 / 1966 / 2894 static).
- **Carousel horses**: one instanced child mesh per carousel (+1 draw call each); 60 (Low, Medium) / 96 (High)
  triangles per horse × 6 / 8 / 8. The carousel spinner without horses is 620 / 860 / 860.
- CPU (browser, SwiftShader, 1000 iterations): `updateParkLife()` (visitor steps + crowd buffers for 24 people on
  Low / 64 on High) 0.022 / 0.042 ms per frame; `animateSpinner()` for all spinners, horses and trains of the loaded
  chunks 0.003 / 0.006 ms. Both allocation-free per frame (trains and horses are pure functions of time:
  `placeRide()` / `placeHorses()` write straight into the instance matrices).
- Measured in the browser (SwiftShader, Pixel 7 viewport, summer 13:00, default zoom, 6 samples after loading),
  main-pass triangles / draw calls:

  | Spot | Low | Medium | High |
  |---|---|---|---|
  | amusement park 42,57 | 70k / 36 | 94k / 37–39 | 108k / 41 |
  | amusement park 40,58 | 70k / 36 | 96k / 38–39 | 140k / 48 |

  At 40,58 on High the chunks themselves are 125k (block decor, facades); the crowd adds 6.6k, horses 1.5k, trains
  0.8k. Real players standing in view still cost 5 meshes each (10 with the x-ray silhouette).

## Seasonal decoration: farms, lots for sale, parks (2026-12-04)
- Everything is baked into the chunk's existing ground / solid / lit batches: **no new meshes, no textures**. Flat
  marks (farm yard, tracks, pond, park paths, rink scratches, lot lawn stripes and snow marks) go into the ground
  mesh and are drawn on every tier; props follow the `decor` level (Low 0 = flat marks only). String lights, the
  Christmas-tree star and baubles use the night-glow (`lit`) batch; the tree's light pool joins the existing pool
  mesh (hidden on Low). In winter, park ponds are drawn as ice in the ground mesh, so a chunk whose only water is a
  park pond has **one draw call less**. `chunkDecor()` now runs once per chunk build (its items also tell the ground
  pass where farm rows must not be drawn).
- Ground variation: a value-noise colour drift is free (vertex colours); soft patches are one 6-triangle hexagon on
  ~14% of open natural tiles: ~1–1.5k triangles per wild chunk, less in the city.
- Triangles added per chunk, 16 Nova City chunks built with the real code (`buildChunk`), average / worst chunk:

  | Tier (`decor`) | summer | autumn | spring | winter |
  |---|---|---|---|---|
  | Low (0) | +0.1k / +1.0k | +0.6k / +1.8k | +0.4k / +1.7k | +0.9k / +3.4k |
  | Medium (1) | +0.9k / +2.6k | +1.6k / +3.7k | +1.5k / +3.3k | +2.3k / +7.6k |
  | High (2) | +1.2k / +3.9k | +1.9k / +3.9k | +1.7k / +4.3k | +2.4k / +7.8k |

  The worst chunk (2,2) holds three farms and a lot block. Per model on High after camera-facing culling
  (summer / winter): barn 98 / 104, silo 82, orchard tree 74 / 72, harvest corner 48 / 102, farm pond 71 / 63,
  flower bed 74 / 43, seasonal prop 18 / 63 (snowman), Christmas tree 196 in winter (174 for the summer flower
  bed), park path tile 10 / 20, a 4×4 lot for sale 261 / 422 (rope fence, saplings, board, stakes, snow marks);
  string lights are 12 octahedra per tree.
- Measured in the browser (SwiftShader, Pixel 7 viewport, winter 13:00, default zoom, max of 4 samples) at farm
  blocks −24,−24 · 88,−24 · 88,88, the four lot blocks −8,8 · −22,58 · 74,74 · 10,90, parks 8,24 · 24,−22 and the
  city hall plaza 26,26, main-pass triangles / draw calls: Low 35–83k / 14–33, Medium 45–115k / 16–42, High
  48–127k / 23–45 everywhere except the plaza. At 26,26 the total varied between runs (Medium 135–164k,
  High 119–181k, 45–51 calls) with what was loaded around it. Hiding everything but the chunk meshes gave 117–149k
  there, of which these decorations are ~+5.5k (bench above). The rest is the city-fill landmarks next door (the
  amusement-park chunk alone is ~41k on High in winter). **Follow-up:** the 26,26 view on Medium/High in winter is
  at or above the 150k budget and needs a separate trim of the landmark chunk.
  Re-measured by the lead after both agents landed: 107k and 163k on Medium in two runs (only the set of streamed
  chunks differed). A per-caller profile of the four central chunks (winter, High, 120k) shows no single hot spot:
  trees 14k, ground 10k, sidewalks 9k, street furniture 8.5k, lamps 5.4k, then landmarks 1–2.5k each (ride
  spinners are not culled: carousel 2.0k, ferris wheel 1.6k). Any trim would cut several small things at once;
  left as is for now because only this view, and only some runs, go over.
