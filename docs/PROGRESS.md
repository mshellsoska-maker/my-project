# Progress

_Last updated: 2026-12-03_

## Done
- Foundation, database, full API (see CHANGELOG.md and API.md).
- Web client (apps/web): isometric Phaser world + all main React screens, ru/en; checked visually (day, sunset,
  night) with Playwright screenshots.
- Admin panel (apps/admin) with role-scoped sections; checked visually.
- Tests: 53 Vitest (34 unit + 19 API integration) + 4 Playwright E2E — all passing; typecheck and lint clean;
  `pnpm deploy:dry` bundles the Worker (~220 KB gzip) without deploying.
- CI workflow (.github/workflows/ci.yml), wrangler.toml with placeholders, full docs set.

## In progress
- Nothing mid-way.

## Next
- Owner decision: deployment (needs Cloudflare account, bot token; see DEPLOYMENT.md).
- Onboarding tutorial; interiors/outfits/role-editor UIs; code-splitting (see TASKS.md, KNOWN_ISSUES.md).
