# Changelog

## 0.1.0 — 2026-12-03 (unreleased, not deployed)
### Added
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
