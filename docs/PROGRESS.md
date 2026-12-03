# Progress

_Last updated: 2026-12-03_

## Done
- Stage 0–1 foundation: monorepo, strict TS, ESLint, Vitest; shared catalog; engine; world generator; economy formulas (unit tests).
- DB: full D1 schema (`migrations/0001_init.sql`), generated seed (Nova City 64×64: system buildings, 36 lots, products, reward bands).
- API (Hono, all under `/api/v1`): auth (initData HMAC, dev, admin one-time code), me/characters/outfits, world (meta, chunks+ETag, updates, presence, buildings), travel (A*), jobs (professions, shifts with server-scored mini-tasks, NPC contracts), shops, inventory, bank (transfers, savings), market (listings), exchange (order book), direct trades (revisioned, atomic), plots/construction/projects/expansion/production/income, organizations (RBAC, treasury, items, log), cities (found/join/tax/grants), rankings (live boards incl. F2P & Supporters, monthly close with immutable snapshots, archive, hall of fame), seasons (free track claims), rewards, championships (equal-start seeded tasks), social (profiles w/ privacy, friends/blocks, notifications, reports, appeals, interiors), premium store (Telegram Stars; flag OFF), bot webhook (/start /play /profile /ranking /season /help /settings /paysupport /admin), admin API (roles, moderation, flags/config, economy, periods, reward review, products, prizes, refunds, audit), cron (projects, periods, championships, production + Telegram notifications), Worker entry + Node dev server.
- Tests: 45 unit + 19 API integration tests (concurrency: double buy, plot race, double claim, duplicate payment webhook, period close twice; D1 statement budget). All passing as of this commit.

## In progress
- Web client (apps/web): React + Phaser iso world, HUD, screens, i18n.

## Next
- Admin panel UI (apps/admin), Playwright E2E, GitHub Actions CI, remaining docs (ARCHITECTURE, API, DATABASE, SECURITY, ECONOMY, DEPLOYMENT, TESTING, COSTS, ...), wrangler.toml.
- Deployment only after owner permission + secrets (bot token, Cloudflare account).
