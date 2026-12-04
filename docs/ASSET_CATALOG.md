# Asset catalog

All world graphics are **procedural low-poly geometry generated in code**: no downloaded models, textures or
paid generators (see ASSET_LICENSES.md). The visual catalog is in the app: More → Settings → **Art & asset
catalog** (`screen: 'catalog'`). It renders isometric thumbnails with the same functions as the world
(`apps/web/src/game/thumbs.ts`).

| Group | Source | Items |
|---|---|---|
| Buildings | `game/three/models.ts → building()` | One per catalogue type (`BUILDINGS`), styled by `style`:<br>• homes: house, cottage, apartment, farm<br>• towers & offices: tower, office<br>• commerce: shop, cafe, market<br>• public: civic, bank, station<br>• production: industrial, warehouse, greenhouse<br>• open spaces: garden, fountain, statue<br>• under-construction state (scaffolding + crane)<br>Levels add floors. |
| Building details | same | windows with sills in three rhythms (single, paired, tall), shutters, flower boxes, glass/wood doors with handles, porch roofs and lamps, entrance canopies with downlights, gable roofs with overhang, parapets, rooftop kit (AC units, water tanks, antennas with a red light, solar panels, roof access boxes, vents), striped awnings with valances in the shop's colour, sign boards with icon shapes (shirt, apple, house, wheel, bread, scissors, bag, cup, basket, cross, gear, crate, book, ring) and blade signs, ground-floor shops on apartment blocks, balconies and balcony bands, office fins, columns + pediments with lanterns, domes, flags, saw-tooth roofs, chimneys with caps, roller doors with work lamps, loading docks, cafe umbrellas and string lights, market produce crates, car-dealer show car, greenhouse grow lights. At night windows light up in a changing subset (`game/three/nightglow.ts`). |
| Nature | `tree()` | oak, pine, snow pine, palm, bush, flowers, rock, cactus, street tree in a planter. Crown colours change by season. |
| Street | `lamp()`, `bench()`, chunk builder | street lamp (glowing head + light pool), bench, fountain, hedge, plot-for-sale stakes + sign + floating marker |
| Ground | `game/three/chunk.ts` | 16 tile types with per-tile colour jitter; raised curbs, sidewalks and plaza pavers; river banks and water surface; bridges with rails; road lane markings and zebra crossings at intersections; farmland rows |
| Block decor | `game/three/decor.ts` (placement: `chunkDecor()` in world-generator) | residential: picket / wood fences, hedges, driveways, stepping-stone paths, parked cars (8 colours), mailboxes, garden sheds, garden beds, fruit trees, playground (slide tower, swings, sandbox/seesaw), benches, parking with slot lines<br>• commerce/civic/plaza: paving inlays with planter trees, cafe terraces (deck, tables, chairs, umbrellas), kiosks (news, food, flowers, coffee; lit window at night), planters, bike racks, advertising pillars<br>• industrial: loading bays (hazard stripes), box trucks, container stacks, pallets and crates, forklift, chain-link fence<br>• farm: crops (wheat, corn, cabbage, pumpkins by season), tractor, round/square hay bales, scarecrow, rail fence<br>• lots: rope fence with posts, bare patch, grass tufts<br>Snow on roofs, cars, hedges, fences and bales in winter. |
| Vehicles | `vehicle()` | car (8 colours), van, bus; wheels, glass, tail lights, headlights that glow at night |
| People | `game/three/character.ts` | Built from the player's `Appearance`:<br>• body: skin, hair (short/buzz/long/bun/curly/mohawk/bald)<br>• clothes: top (tshirt/shirt/hoodie/jacket/suit/dress), bottom (jeans/shorts/skirt), shoes<br>• hats: cap, beanie, top hat, crown<br>• glasses, plus scarf, cape or backpack<br>A walk cycle swings the limbs. 16 NPC looks are in `game/looks.ts`. |
| UI | `ui/kit.tsx`, `lucide-react` icons (ISC) | glass panels, chips, item tokens, 3D avatar portraits |
| Fonts | `@fontsource-variable/manrope`, `@fontsource-variable/space-grotesk` | OFL-1.1, self-hosted |

To add an asset, write a function that fills a `Batch` (solid / lit / glass / water builders), then add a
`Thumb` for it in `screens/catalog.tsx`, so it is visible and reviewable there.
