# Asset catalog

All world graphics are **procedural low-poly geometry generated in code**: no downloaded models, textures or
paid generators (see ASSET_LICENSES.md). The visual catalog is in the app: More → Settings → **Art & asset
catalog** (`screen: 'catalog'`). It renders isometric thumbnails with the same functions as the world
(`apps/web/src/game/thumbs.ts`).

| Group | Source | Items |
|---|---|---|
| Buildings | `game/three/models.ts → building()` | One per catalogue type (`BUILDINGS`), styled by `style`:<br>• homes: house, cottage, apartment, farm<br>• towers & offices: tower, office<br>• commerce: shop, cafe, market<br>• public: civic, bank, station<br>• production: industrial, warehouse, greenhouse<br>• open spaces: garden, fountain, statue<br>• under-construction state (scaffolding + crane)<br>Levels add floors. |
| Building details | same | windows with sills (a lit/unlit share), doors, gable roofs with overhang, parapets, rooftop units, awnings with stripes, glowing signs, balconies, columns + pediments, domes, flags, saw-tooth roofs, chimneys, roller doors, loading docks, cafe umbrellas |
| Nature | `tree()` | oak, pine, snow pine, palm, bush, flowers, rock, cactus, street tree in a planter. Crown colours change by season. |
| Street | `lamp()`, `bench()`, chunk builder | street lamp (glowing head + light pool), bench, fountain, hedge, plot-for-sale stakes + sign + floating marker |
| Ground | `game/three/chunk.ts` | 16 tile types with per-tile colour jitter; raised curbs, sidewalks and plaza pavers; river banks and water surface; bridges with rails; road lane markings and zebra crossings at intersections; farmland rows |
| Vehicles | `vehicle()` | car (8 colours), van, bus; wheels, glass, tail lights, headlights that glow at night |
| People | `game/three/character.ts` | Built from the player's `Appearance`:<br>• body: skin, hair (short/buzz/long/bun/curly/mohawk/bald)<br>• clothes: top (tshirt/shirt/hoodie/jacket/suit/dress), bottom (jeans/shorts/skirt), shoes<br>• hats: cap, beanie, top hat, crown<br>• glasses, plus scarf, cape or backpack<br>A walk cycle swings the limbs. 16 NPC looks are in `game/looks.ts`. |
| UI | `ui/kit.tsx`, `lucide-react` icons (ISC) | glass panels, chips, item tokens, 3D avatar portraits |
| Fonts | `@fontsource-variable/manrope`, `@fontsource-variable/space-grotesk` | OFL-1.1, self-hosted |

To add an asset, write a function that fills a `Batch` (solid / lit / glass / water builders), then add a
`Thumb` for it in `screens/catalog.tsx`, so it is visible and reviewable there.
