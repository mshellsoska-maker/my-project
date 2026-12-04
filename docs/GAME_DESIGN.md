# Game design

## Core loop
Work a shift (mini-task) → earn PC + XP → buy food/clothes/materials → buy a plot and build → produce goods and
earn income → trade on the market/exchange → fund expansion and city projects → climb monthly rankings and the
season track → repeat with higher professions and bigger buildings.

## Character
Name (3–20 chars), language, appearance editor (skin, hair, top, bottom, shoes, hat, glasses, accessory, colours);
some styles are unlocked by owned clothing items. Level and XP, energy (100, regenerates 1 per 90 s, faster with a
home), profession with its own level.

## Professions & mini-tasks
16 professions (courier, seller, warehouse worker, farmer, factory worker, builder, driver, mechanic, logistician,
designer, accountant, programmer, …) unlocked by level and tied to workplaces. Each profession has its own job
task, generated from a server seed (the client draws it, the server regenerates and re-scores the answer):
- **deliver** (courier, driver) — a van with limited capacity, parcels of different sizes, roadworks to drive
  around; reload at the depot. Score = (optimal distance / your distance)².
- **stock** (warehouse worker, farmer) — put each item on the right shelf, expired goods go to waste.
- **load** (logistician) — pack boxes (rotatable) into a truck bed; score = filled area. A perfect pack always exists.
- **assemble** (factory worker, builder, mechanic, engineer) — fit parts in blueprint order (house, bicycle, car,
  machine), ignore stray parts; mistakes cost 15 % each.
- **register** (seller, accountant) — total with discounts, exact change, bonus for the fewest notes and coins.
- **schedule** (manager, project manager) — split jobs between three workers; score = (optimal / your makespan)².
- **sequence** (designer, programmer, architect) — repeat a pattern on a 3×3 grid.
Championships keep the four classic tasks (sort, route, cashier, sequence).

## Businesses
Players can buy workplaces (see ECONOMY "Businesses"). Workers choose where to work by the wage shown in the Work
tab; owners keep the till funded, set wages, upgrade and resell. The owner earns from every shift worked there.
Pay = base pay × score × profession-level bonus. Minimum and maximum shift duration are enforced.

## Homes & interiors
Every functional building has its own isometric interior (shared plan in `packages/shared/src/interiorPlan.ts`,
used by both server and client). Each building gets a unique variation of its type's layout from a seed
(`building id × 64 + unit`): mirrored rooms, swapped and tinted props, a finish palette. Only the current room is
drawn; rooms on other floors are reached by stairs (houses) or lifts (towers, offices, banks).
- **Homes.** A house (whole building) or an apartment (one unit of a block, each with its own layout) is bought from
  the city for PC. One home per player. A flat starts with a living room, kitchen, bedroom and bathroom; a house
  adds a garage downstairs and, up the stairs, the bedroom, a kids' room and a second bathroom.
- **Enlarge** (levels 2–5) adds a study, a guest room, a gym and a home cinema. **Renovate** (basic → good →
  designer → luxury) changes walls, floors and colours. **Furnish**: cyan spots on the floor take furniture from the
  inventory. Level, finish and comfort (furniture) speed up energy regeneration.
- **Visits.** The owner chooses who may come in: only me, friends, everyone. The server checks it.
- **Business premises** can be renovated by their owner (+5% revenue per finish level). Staff rooms (kitchen,
  office, vault…) open only to the people who work there; customers stay in the public hall.
- **Real players only.** People shown inside are players present at the building right now (workers at their
  stations, the owner, visitors) — never NPC fillers.

## World
Nova City: a 64×64 starting city with a 16-tile street grid (sidewalk, two-lane road), civic buildings (city hall,
bank, job center, market, construction center, bus station, shops, café, factory, warehouses, greenhouse, homes).
Beyond it: deterministic biomes (plains, forest, hills, mountains, desert, snow, snowy pine forest, coast, lakes). Wild chunks become districts
through funded expansion projects; cities can be founded at least 3 chunks away from others.
Travel: teleport — instant and free, the server moves the character to the building entrance (owner decision; DECISIONS #15). With config `teleportTravel=0` the older modes return: walk/bicycle/bus/taxi/car with real durations computed by the server (A* on the tile map).
Day lasts 2 real hours by default; weather is deterministic per region and time.

### Nova City size and the map
Nova City is 8×8 street blocks (128×128 tiles, chunks −1…2): the original centre (bank, Job Center, City Hall,
market) and 48 districts around it — housing, shopping streets, an office quarter, industry, farms, parks, a bus
station, a downtown of skyscrapers, villa streets, an amusement park (ferris wheel, roller coaster, carousels) and
4 blocks of plots for sale (the other 7 lot blocks were built up by the city in 0013; plots outside Nova City are
sold in developed territories). The camera streams only the chunks around it, so a bigger city costs no
frame time. A minimap (top right on the World tab) shows the city as the camera sees it, with you and the camera's
view; tapping it opens the city map: drag, zoom, tap a place to fly the camera there.

## Buildings & production
Player buildings: houses/cottages/apartments (home, energy regen), shops/cafés (income), workshops (sawmill,
stoneworks, metalworks, mill, bakery, textile mill, tailor, furniture workshop), farms, lumber camps, quarries,
warehouses, decorations. Construction takes PC + materials and real time; upgrades raise output.

## Social
Friends (requests, online status, location of friends only), blocks, privacy (public/friends/private), reports and
appeals, direct trades, gifts, organizations (company, shop, factory, farm, construction, transport, bank, tech,
community, club) with custom roles and permissions, treasury and shared inventory, cities with citizens, mayor,
tax and history. Notifications in-app and via the bot (per-category opt-out).

## Competition
Monthly UTC periods with live boards and immutable snapshots; reward bands per category; F2P board excludes anyone
who purchased that month; Supporters board recognises supporters without ranking by spend. Quarterly seasons with
themes and a free reward track. Championships: same puzzle seed for everyone, limited attempts per day.
