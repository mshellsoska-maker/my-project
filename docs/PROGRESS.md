# Progress

_Last updated: 2026-12-03_

## Done
- Foundation, database, full API (see CHANGELOG.md and API.md).
- Web client (apps/web): 3D Three.js world (low-poly, day/night, shadows) + all main React screens, ru/en; checked visually (day, sunset,
  night) with Playwright screenshots.
- Admin panel (apps/admin) with role-scoped sections; checked visually.
- Tests: 54 Vitest (34 unit + 20 API integration) + 4 Playwright E2E — all passing; typecheck and lint clean;
  `pnpm deploy:dry` bundles the Worker (~220 KB gzip) without deploying.
- CI workflow (.github/workflows/ci.yml), deploy workflow (.github/workflows/deploy.yml), full docs set.
- **Deployed** (free tier, owner-approved): https://parallel.mshellsoska.workers.dev — D1 migrated, health OK,
  Worker secrets SESSION_SECRET / WEBHOOK_SECRET / ADMIN_TELEGRAM_IDS set.
- Art direction "Modern Isometric Life": design system, Dark Glass UI, isometric camera, seasons, quality tiers,
  perf overlay, asset catalog (DESIGN_SYSTEM.md, ASSET_CATALOG.md, PERFORMANCE.md).
- Bot auto-setup (cron + owner-only `POST /admin/telegram/setup`, admin "Connect bot" button).

## In progress
- Nothing mid-way.

## Next
- Owner: add `BOT_TOKEN` as a Worker secret in the Cloudflare dashboard; within 10 min the cron wires the bot.
- Then: open the game from the bot (creates the owner account), `/admin` in the bot → sign in at `/admin/`.
- Onboarding tutorial; interiors/outfits/role-editor UIs; code-splitting (see TASKS.md, KNOWN_ISSUES.md).
