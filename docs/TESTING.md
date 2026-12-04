# Testing

| Command | What |
|---|---|
| `pnpm typecheck` | strict TS in every package/app |
| `pnpm lint` | ESLint (typescript-eslint, react-hooks) |
| `pnpm test` | Vitest: unit tests (engine, generator, economy, seed freshness) + API integration tests on in-memory SQLite |
| `pnpm test:e2e` | Playwright against the LOCAL stack (fresh `.data/e2e.sqlite`, Vite dev server) |
| `pnpm deploy:dry` | builds the site and bundles the Worker without deploying |

Current status (2026-12-03): 53 Vitest tests (34 unit, 19 API) and 4 E2E tests pass; typecheck and lint clean.

## API integration tests (`apps/api/test`)
`makeWorld()` builds the real Hono app over in-memory SQLite with all migrations and counts statements per request.
Covered: auth, character creation, travel, shifts, shops, market (incl. two concurrent buyers), exchange, direct
trades (revision reset, atomic swap), plots (purchase race), construction/projects, organizations RBAC, cities,
ranking period close (twice → idempotent, snapshots immutable), seasons (double claim), Stars payments (duplicate
webhook, refunds), bot commands, admin areas, ledger invariant `SUM(balance) = 0`, D1 budget ≤ 45 statements.

## E2E (`tests/e2e`)
`missions.spec.ts` plays seller missions end to end (rush hour at the till; delivery day: storage desk → rack →
carry the box through the door → display). It pins the template in the local SQLite and solves the steps with the
engine's `solveStep`, so it stays deterministic. Run one spec: `rm -f .data/e2e.sqlite && pnpm exec playwright
test --trace off tests/e2e/missions.spec.ts`.
Dev sign-in → character creation → rendered city; core screens; RU language persistence; store closed while
monetization is off. Never run E2E or load tests against public infrastructure without the owner's permission.

## Visual QA
In dev builds `?hour=12` pins the displayed time of day (render only; game logic stays server-side).
