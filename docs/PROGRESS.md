# Progress

_Last updated: 2026-12-04_

## Done
- Foundation, database, full API (see CHANGELOG.md and API.md).
- Web client (apps/web): 3D Three.js world (low-poly, day/night, shadows) + all main React screens, ru/en; checked visually (day, sunset,
  night) with Playwright screenshots.
- Admin panel (apps/admin) with role-scoped sections; checked visually.
- Tests: 92 Vitest + 10 Playwright E2E — all passing; typecheck and lint clean;
  `pnpm deploy:dry` bundles the Worker (~220 KB gzip) without deploying.
- CI workflow (.github/workflows/ci.yml), deploy workflow (.github/workflows/deploy.yml), full docs set.
- **Deployed** (free tier, owner-approved): https://parallel.mshellsoska.workers.dev — D1 migrated, health OK,
  Worker secrets SESSION_SECRET / WEBHOOK_SECRET / ADMIN_TELEGRAM_IDS set.
- Art direction "Modern Isometric Life": design system, Dark Glass UI, isometric camera, seasons, quality tiers,
  perf overlay, asset catalog (DESIGN_SYSTEM.md, ASSET_CATALOG.md, PERFORMANCE.md).
- Bot auto-setup (cron + owner-only `POST /admin/telegram/setup`, admin "Connect bot" button).

- Org public profile (0003), paid advantages for Stars (0004, flag OFF), teleport travel — tested
  (API tests incl. premium.test.ts, org-profile.test.ts; E2E store check).
- Job-themed shift tasks; buying businesses (till, wages in escrow, upgrades, resale) (0005).
- Homes & interiors (0006): buy a house / apartment, enlarge, renovate, furnish, visibility, sell; 3D interiors for
  every functional building, unique per building, stairs and lifts between floors; business premises renovation.
  Tests: homes.test.ts, interiorPlan.test.ts, E2E "buys a flat and walks its rooms".

- World ×4 (8×8 blocks, migration 0007), minimap and city map. E2E covers the map.
- Real-time rooms inside buildings (MULTIPLAYER.md): Durable Object `BuildingRooms`, signed tickets, quick
  messages, emotes, paired emotes with consent, person menu, objects (ATM/bank/shop/work), server-checked room
  access. Tests: realtime.test.ts (6), E2E "two players inside the same building see each other".
- Organization headquarters (0008): new building on a free plot or the founder's own building. Tests:
  org-hq.test.ts (4), E2E "founding an organization puts up its headquarters".

- Update 3.0 audit (MASTER_SPEC "Update 3.0 — Living World", ROADMAP phase table): phases 0 (foundation) done;
  phase 1–2 started with the **Mission Engine** (WORK_ENGINE.md): seller missions at real stations inside shops,
  10 templates, variety engine, server scoring, carried boxes (0012). Tests: missions.test.ts (engine 6, API 3),
  E2E "rush hour" and "delivery day".
- Private chat 16+ with filter (0009), admin grants for the owner (0011), road tunnels and building icons, live
  streets on the server (street Durable Object).
- Maintenance mode: staff pass through from the game; players see a localized message (maintenance.test.ts).
- Tests now: 132 Vitest + 14 Playwright E2E; typecheck and lint clean.
- Admin in the Telegram bot (`/admin`, inline buttons: overview, flags, grants, player card, reports, web login
  code; bot-admin.test.ts).
- Live streets on the client: players near each other see one another walk (tap the ground to walk), chat
  bubbles and emotes; E2E "two players on the same street see each other walk and react live".
- Living city visuals (phase 3): block decor, streets with pavers/curbs/signals/bus stops/furniture, traffic that
  obeys the signals (buses, cyclists, pedestrian pairs), shop facades and night windows; camera-facing culling
  keeps every tier under the 150k-triangle budget (PERFORMANCE.md).

- City fill (0013): downtown skyscrapers (4 silhouettes, homes and offices), villa streets, an amusement park with
  a turning ferris wheel and carousels and a roller coaster on 7 former lot blocks; 36 plots stay on sale.
- Tests now: 134 Vitest + 14 Playwright E2E.

## In progress
- Living city: districts with their own look, NPC customers in shops (decoration only).
- Mission Engine for more professions (warehouse, courier, cafe), workstations, mission chains.
- Interactive-world spec §30–48, still open: building info card (hours, services), request access to locked rooms,
  channels beyond the room (building/org/city), meetings, rentals, joint tasks from the person menu.
- Career/job board, B2B contracts.

## Next
- Owner: add `BOT_TOKEN` as a Worker secret in the Cloudflare dashboard; within 10 min the cron wires the bot.
- Then: open the game from the bot (creates the owner account), `/admin` in the bot → sign in at `/admin/`.
- Onboarding tutorial; interiors/outfits/role-editor UIs; code-splitting (see TASKS.md, KNOWN_ISSUES.md).
