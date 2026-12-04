# Changelog

## Unreleased
### Added
- Seasonal decoration so no district looks like a blank sheet (visual only, deterministic, no new draw calls):
  - farms: a farmyard with a red barn (gable roof, X-braced doors, hayloft), a silo and the tractor; a dirt track
    from the yard to a fence gate (tyre ruts in snow); a small pond (frozen in winter, reeds, jetty, ducks); an
    orchard row (blossom in spring, fruit in summer/autumn, bare snowy branches in winter); harvest corners (seedling
    trays, veg crates, pumpkins and apple crates, firewood under snow); irrigation lines with sprinklers. Winter
    fields show dark furrows and stubble between thin snow ridges; hay stacks get tarps and round bales wrap in
    white/green plastic.
  - lots for sale: mown lawn stripes with a stepping-stone path (leaves in autumn, flowers in spring), saplings and
    small firs, a "for sale" board (no text: green header, house pictogram, price strip) on every other lot, pink
    surveyor stakes; in winter snow drifts, a trodden path, footprints, sled tracks, a snowman or a sled. Everything
    on a lot is one item and disappears when a building stands on it.
  - parks & squares: gravel footpaths (a ring and four spokes; trees keep off them), flower beds, benches along
    paths, seasonal props (snowman / sled, leaf piles with a rake, birdhouse and tulips, picnic blanket); the pond
    becomes an ice rink in winter (boards, skaters, scratches) and has lily pads, reeds and ducks otherwise; a
    Christmas tree with gifts, glowing star, baubles and a light pool in winter (a big flower bed the rest of the
    year) in pond-less parks and on squares; string lights glow in park and square trees on winter nights.
  - ground: slow colour drift (value noise) on lawns, snow, squares and fields plus soft patches (drifts, clover,
    worn grass, leaves) on about one open tile in six; park ponds freeze over in winter.
- Living amusement park and parks (decoration only, client-side):
  - roller coaster trains (1 on Low, 2 on Medium/High, three cars with riders, hands up) run the track: slow chain
    up the lift hill, gravity-ish speed down the drop, through the loop and over the camel hill, braking into the
    station and waiting there 3 s. A train's place is a pure function of time (time table over a densely sampled
    track, `placeRide()`), no per-frame allocation. The static trains were removed from the baked model.
  - carousel horses bob up and down their poles while the carousel turns (odd and even horses in opposite phase).
  - park visitors in the amusement park and in every park block: they stroll between free tiles (along the park
    paths where there are some), stop to watch the rides or the pond, queue at the ferris wheel ticket booth (the
    first one leaves every few seconds, others join), sit on benches; a balloon seller with a bunch of balloons
    stands by the wheel and some visitors carry a balloon. Fewer of them late at night. Counts follow the quality
    tier (amusement park 6 / 10 / 14 strollers + queue, other parks 2 / 4 / 6). They are anonymous scenery: no
    names, no stats, never shown as players.
- Ambient people (sidewalk walkers and park visitors) are drawn as one instanced crowd (`Crowd` in
  `game/three/character.ts`): 6 draw calls for everyone instead of 5 per person, which brings the busiest High
  views back under the 60-call budget. Crowd figures are simplified (no hats, glasses or backpacks; long hair is a
  panel); players keep their full characters.
- Rides: the ferris wheel, carousel and roller coaster can be ridden (`POST /rides/:buildingId`, card button
  "Ride · price · +energy"). The ticket (15–40 PC) goes to the city treasury through the ledger, the player gets
  4–8 energy back; up to 4 rides a day. No random rewards. The building card's travel button now says "Teleport".
- Players stay visible behind tall buildings: an x-ray silhouette (you in cyan, others in violet) is drawn only
  where something nearer covers the character (depth test GREATER, additive, no extra draw call when visible).
- 3D models for the city-fill landmarks (visual only, `game/three/models.ts`): skyscrapers in four silhouettes
  (setbacks, crown + spire, twisting slabs, lit crown + helipad) with glass curtain walls, lobbies and red warning
  lights; residential sky towers with balcony bands and a rooftop pool or garden; modern villas with a pool, deck and
  hedges; a ferris wheel and a carousel that turn slowly (`Batch.spinners`, one extra mesh each, animated by the world
  without allocations); a roller coaster with a lift hill, a vertical loop, a station and two trains. Night lights
  (rim bulbs, glowing spokes, valance bulbs, chasing lights, pool glow), winter variants (pool covers, snow), all in
  the asset catalog with extra variants.
- City fill (migration 0013): 7 empty lot blocks of Nova City are built up: two downtown blocks and two more of
  skyscrapers (`skyscraper` offices — a workplace for designers, accountants, programmers and managers — and
  `sky_residence` homes), two villa streets (`villa`, buyable homes), an amusement park (`ferris_wheel`,
  `roller_coaster`, `carousel`, cafe, fountains). 36 plots in 4 blocks stay on sale; lots players already own
  are kept.
- Performance: chunk geometry keeps only faces the fixed isometric camera can see (`Builder.cull`), the solid
  material casts shadows from both sides, and road tiles are merged into runs. 30–48% fewer triangles per chunk;
  default-zoom views measured 62–131k triangles on all tiers (budget 150k, was up to 251k). The world now passes
  the tier's `decor` level to chunk building.
- E2E: tests with two players close their extra browser contexts afterwards (leftover 3D pages slowed later
  tests in software GL); new two-client street test. Full suite: 14 passing in ~4 min.
- Streets & traffic life (visual only): sidewalks are warm stone pavers with a raised granite curb toward the road
  (distinct from snow and grass in every season; swept-snow ridge in winter, fallen leaves in autumn); stop lines
  before crosswalks, green bike lanes along roads running along X, parking bays (white) and bus bays (yellow) along
  roads running along Y. Deterministic street furniture on sidewalk tiles (`streetObject` in world-generator,
  tested: only on sidewalks, never on crossings): traffic signals on two corners of every junction, hydrants, bins
  (+ recycling), bus shelters (one per direction per 32 tiles, glowing ad panel), benches facing the road,
  newspaper boxes, bike racks, parked cars with meters at the curb; snow on shelters, bins, benches and parked
  cars in winter. Models in `game/three/street.ts`, in the asset catalog. Traffic: signals cycle on the server
  clock (one shader, two uniforms); cars and buses brake for red/yellow at the stop line and keep their distance
  in a lane; buses pull in at bus stops and dwell; cyclists ride the bike lanes; pedestrians keep to the building
  side, wait for green before crosswalks and sometimes walk in pairs. Ambient NPCs are decoration only (no names,
  no stats). Car headlight meshes are hidden by day. New quality fields `buses`, `cyclists`, `pairs`.
- Facades and night lighting (visual only): shops read as shops from the street: awnings, valance and sign in the
  shop's colour with an icon made of simple shapes (shirt, apple, house, wheel, bread, scissors, cup, basket…; no
  real brands), a blade sign on two-storey shops, glass doors, kick plates; car dealer show car and flags, market
  produce crates, cafe string lights. Apartments get a window rhythm per building (single / paired / tall), stacked
  balconies, an entrance canopy with a downlight, and on some blocks a ground-floor shop with awning and sign;
  houses get shutters, flower boxes, a porch roof with a lamp, chimney caps and a mailbox. Flat roofs carry AC units,
  water tanks, antennas with a red light, solar panels and roof access boxes. Offices and towers: lit lobbies with a
  canopy, fins, logo sign; residential towers get balcony bands. All deterministic per building.
  At night a random, slowly changing subset of windows glows (busy in the evening, few lights after midnight, some
  cool "TV" windows), signs, valances and lamp heads glow in their own colours, and warm additive light pools lie
  under street lamps and in front of shopfronts, doors and civic steps; car tail lights glow red. Driven by three
  shader uniforms (`game/three/nightglow.ts`), no geometry rebuilds and no new draw calls. Golden hour is warmer
  (low orange sun, warm ground bounce). New quality fields `lightPools` (off on Low) and `facadeDetail` (0/1/2).
- Lived-in city blocks (visual only): every street block is filled with deterministic decoration by district.
  Residential: property-line fences and hedges, front fences with gates, driveways with parked cars, mailboxes,
  stepping-stone paths, garden sheds, garden beds, backyard and fruit trees, apartment parking and playgrounds with
  a bench. Commerce/civic/plaza: paving inlays with planter trees, cafe terraces (umbrellas folded away in winter),
  kiosks, planters, bike racks, advertising pillars, small car parks. Industrial: loading bays, trucks at the
  docks, container stacks, pallets and crates, forklifts, chain-link fences with gates. Farms: seasonal crops
  (sprouts, wheat, corn, cabbage, pumpkins; furrows under snow), tractor, hay bales, scarecrow, rail fence.
  Empty lots get a low rope fence (and a bare patch / tall grass), lots with a building do not. Placement is
  `chunkDecor()` in `@parallel/world-generator` (pure, tested: never on roads, sidewalks, water or footprints);
  models are in `game/three/decor.ts`, baked into each chunk's existing meshes. New quality field `decor`
  (Low: flat ground marks only, Medium: main props, High: all). All models are in the asset catalog.
- Live streets in the 3D world: players nearby appear and walk in real time (server paths), quick messages and
  emotes pop up above their heads, and tapping the street walks you there (a ring marks the spot); too far → the
  teleport offer. Two-browser E2E.
- Admin panel right in the Telegram bot: `/admin` opens an inline menu (overview, maintenance on/off in one tap,
  feature flags, open reports, owner's self grants, web admin code); `/p` finds a player and shows a card with
  grant and ban buttons; `/grant`, `/ban`, `/unban`, `/maint on|off`. Same roles, checks and audit as the web panel;
  staff see the admin commands in the bot menu.
- Seller missions (Mission Engine, Update 3.0 phase 1–2): a seller shift in a shop is a short mission of 2–3 steps
  at real stations inside the building — scan at the till (price book for damaged barcodes), take payment (card or
  cash, change in the fewest notes), check a delivery in storage, take boxes from the rack and carry one in your
  hands to the right display, rotate stock first-expiry-first, fix price tags, refunds by store policy, stock
  count, pack an online order. 10 templates; the variety engine avoids repeating the last ones. Each step is scored
  on the server and explained when wrong; pay once at the end (migration 0012). Cafes keep the classic task.
### Changed
- Maintenance mode lets staff (any role in admin roles, checked on the server) through from the game itself, so the
  owner can check the world before opening it; players see the message in their language.
### Fixed
- Interior: a profile refresh (after pay or XP) no longer rebuilds the room mid-walk, which dropped the pending
  door or station (the player stopped in front of the door).
- Road tunnels: wherever a street reaches the edge of developed land it runs into a mountain band with a lit
  concrete portal; cars drive into the dark bore and come out of it (no more cars vanishing into nothing).
  Moves outward automatically when a neighbouring territory is developed. Seasonal snow on the slopes.
- Icons over buildings: my home, my work, my organization, my business (always shown) and city services (fade
  with zoom, toggle in Settings → Graphics, hidden on Low). One draw call; tapping an icon opens the building.
- Private text chat (16+, owner decision): tap a player (street card or the person menu inside a building) → Chat;
  More → Chats lists conversations with unread badges. Works only when both players switched on "I am 16 or older"
  in Settings (self-declared, not verified — said in the UI). Automatic filter (links, phone numbers, e-mails,
  @names, messengers, ru/en abuse incl. spaced-out letters, shouting/spam) with the refusal reason shown, rate and
  first-contact limits, block, report a message (moderators see a snapshot and can hide it, audited), in-app
  notifications without text, messages deleted after 30 days (migration 0009).
- Admin "Grants (owner)": the owner gives any player (by public id) PC, items, "each material ×N", a level and full
  energy; quick self-grant buttons for testing (+10k/100k/1M PC, level 10/20/50, energy, all materials). PC is
  minted through the double-entry ledger, every grant is audited and recorded once (idempotent), and the recipient
  leaves the month's honest (F2P) ranking, as after a purchase. Other admin roles get 403.
- Organization public profile: tagline, description, recruiting switch and wanted professions; job seekers filter
  organizations "hiring my profession"; the building card shows the owner's pitch; text filter (links, contacts,
  abuse, shouting) and moderator hide/restore with audit.
- Paid advantages for Stars (flag still OFF): VIP perks, 24 h boosts, energy cells, speed-up tokens, founder pack,
  material kits; daily Stars cap; store with categories, VIP perk list and "your bonuses"; HUD boost pill; speed-up
  buttons on construction and production.
- Short how-to-play guide (6 steps) before the first game; can be skipped and reopened from Help.
- Businesses: buy a workplace from the city or another player, fund its till, set wages (50–150%), see the day's
  revenue / wages / tax / profit, upgrade it (+10% revenue per level), list it for sale; owned shops keep 10% of
  sales. The Work tab shows each workplace's owner and wage. "Businesses" screen lists what is for sale.
- Job-themed shift tasks: deliver (van capacity, roadworks, depot reloads), stock shelves, load a truck, assemble by
  blueprint, serve at the till (discounts, change, fewest notes), split team jobs. Each profession gets its own.
- Homes and interiors: buy a house or an apartment, look inside any building first; each building has its own
  variation of its type's interior. Houses have two floors (stairs), flats four rooms; enlarge (study, guest room,
  gym, home cinema), renovate (4 finishes), furnish spots with furniture, choose who may visit, sell back to the city.
  A home speeds up energy regeneration. Business owners renovate premises for +5% revenue per finish.
  "Go inside" on every building with an interior; staff-only rooms are locked for visitors.
- Nova City is four times larger (8×8 street blocks, 201 new system buildings: homes, shops, offices, banks,
  factories, farms, parks, a second bus station, 63 new plots). Minimap and a full city map with pan, zoom and
  tap-to-look.
- Real-time inside buildings: everyone in the same building or apartment sees each other walk, sit, work, react
  and talk (Durable Object per building on Cloudflare, `ws` hub locally). Quick messages only (no free text),
  emotes, handshake / high five with consent, tap a person for profile / friend / trade / block / report, use ATMs,
  tills and desks, room access checked on the server by role. See MULTIPLAYER.md.
- Organization headquarters (0008): every organization lives in a building. Founding either puts up a new HQ on
  the nearest free plot (fee + plot price; the founder pack covers both) or turns a building the founder owns
  (a bought business, an office they built) into the HQ. The building takes the organization's name, members
  are staff inside, the building card offers "Found an organization here", and older organizations can build an
  HQ from their treasury. Dissolving returns the building to the founder.
- Live streets: everyone on the map sees the people around them walk, talk (quick messages) and react in real
  time; tap the ground to walk there, or teleport to any open point of the map that is too far to walk. Position
  is saved once when you leave the streets, not on every step (migration 0010).
### Fixed
- New players could not start working: tapping a profession did nothing away from the Job Center, and shifts
  could only be started from a workplace's card. The Work tab now signs you up (teleporting to the Job Center),
  lists the nearest workplaces with "Work here" (teleport + start) and runs the task in place. E2E covers it.
### Changed
- Travel is a teleport (instant, free) with a beam effect; walking/vehicles stay behind config `teleportTravel=0`.
  The travel button now simply shows the destination's name.
- Store: while payments are off it shows prices for information and a clear notice instead of disabled buttons
  (the owner sees where to switch them on); payment results are explained (cancelled, failed, outside Telegram).

## 0.1.0 — 2026-12-03 (deployed to the free tier)
### Changed
- Art direction "Modern Isometric Life": design system (docs/DESIGN_SYSTEM.md) with Dark Glass UI, new
  palette, Manrope + Space Grotesk; compact HUD, floating dock, floating object cards; true isometric camera;
  seasons (spring blossom, autumn leaves, winter snow on ground/roofs/trees); graphics quality tiers
  (Auto/Low/Medium/High) with FPS/performance overlay; in-app asset catalog (docs/ASSET_CATALOG.md).
- The world is now real 3D (Three.js) instead of isometric pixel sprites: low-poly buildings by style, trees,
  street lamps, cars and walking 3D characters; sun shadows, day/sunset/night lighting with glowing windows and
  lamp light; crisp rendering on high-DPI phones. UI avatars use the same 3D model. Phaser removed.
### Added
- Deploy workflow (GitHub Actions) and the live Worker at parallel.mshellsoska.workers.dev.
- Bot auto-setup from Worker secrets (cron check + owner-only admin action).
- Foundation: pnpm monorepo, shared catalog/config/schemas, game engine, world generator, economy formulas.
- D1 schema with ledger, inventory, world, construction, organizations, cities, markets, trades, payments,
  rankings, seasons, championships, moderation, audit; generated Nova City seed.
- API v1: auth (initData, admin one-time codes), characters, world/chunks/presence, travel, jobs and mini-tasks,
  shops, inventory, bank, market, exchange, direct trades, plots/construction/projects/expansion/production,
  organizations (RBAC), cities, rankings + monthly snapshots, seasons, rewards, championships, social, premium
  (Stars, flag off), bot webhook and commands, admin API, cron.
- Mini App: isometric Phaser world with day/night, weather, lights, traffic, pedestrians; HUD; work, market,
  character, bank, properties, projects, organizations, cities, rankings, season, championships, friends, trades,
  notifications, premium, settings, report, help; Russian and English.
- Admin panel, Playwright E2E, GitHub Actions CI, wrangler config, documentation.
### Fixed
- Flat roofs rendered black (chained colour shading).
