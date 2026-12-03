# Architecture

PARALLEL runs on one Cloudflare Worker (free plan) with a D1 database. The Worker serves the API, the static
Mini App and admin panel (Workers Assets), and a cron trigger.

```
Telegram client ──► Mini App (React + Phaser, static assets) ──HTTPS──► Worker /api/v1/* ──► D1 (SQLite)
Telegram Bot API ──webhook──► Worker /api/v1/telegram/webhook          ▲
Cron (*/10 min) ──────────────► runCron(): projects, periods, championships, notifications
```

## Packages
| Package | Role |
|---|---|
| `packages/shared` | Catalog (items, buildings, professions, recipes, shops, rankings, seasons), config + feature flags, zod schemas, DTOs, error codes. Single source of truth for client and server. |
| `packages/game-engine` | Pure, deterministic: rng/noise, iso projection, A*, game clock + day/night, weather, mini-task generation and scoring. |
| `packages/world-generator` | Deterministic terrain/biomes, Nova City layout, chunk generation (32×32 tiles). |
| `packages/economy` | Pure formulas: levels, energy, pay, fees, plot prices, expansion cost, ranking caps, interest. |
| `packages/database` | `Db` interface (D1 shape), `SqliteD1` for Node (`node:sqlite`, batch = transaction), migration runner. |
| `packages/localization` | i18n resources (en, ru), typed so every language has every key. |
| `apps/api` | Hono app (`createApp`), Worker entry, Node dev server, routes, services (periods, payments, cron). |
| `apps/web` | Telegram Mini App: React 19 + Zustand + TanStack Query UI over a Phaser 3 isometric scene. |
| `apps/admin` | Admin panel (React), served at `/admin/`. |

## Server authority
The client never decides an outcome. Time (`X-Server-Time`), money, positions, travel arrival, task scores,
production results and ranking points are computed on the server. Mini-tasks are generated from a server seed
and re-generated server-side for scoring; the client only submits answers.

## Atomicity on D1
D1 has no interactive transactions, but a `batch()` is one transaction. Every multi-step mutation is built with
the `Tx` builder (`apps/api/src/lib/tx.ts`) and committed as ONE batch:
- `transfer()` writes a double-entry ledger row (unique idempotency key) and moves balances; CHECK `balance >= 0`
  aborts the batch on overdraft.
- `assert()` / `assertChanged()` turn guard conditions into a statement that raises inside the batch
  (trigger `assert_tr`), so a lost race aborts everything.
- Conditional statements (`Cond`) let one batch express "only if both sides confirmed" (direct trades).
- Budget: ≤ 45 statements per request (D1 allows 50); a test checks the main endpoints.

## Lazy housekeeping
Period close, championship finalisation and construction completion run lazily on reads and from cron. Each is
an idempotent status transition (`WHERE status = 'open'`), so running it twice is harmless.

## Client rendering
- Projection `sx = (x − y)·32`, `sy = (x + y)·16` (64×32 tiles). Ground: one Phaser Blitter per chunk.
- Buildings, props and characters are procedural canvas textures (no third-party art), depth-sorted by footprint.
- Night: full-screen MULTIPLY overlay tinted by `ambientTint(hour)`; windows/lamps are ADD-blended light textures
  above it. Weather particles via Graphics. Cars and pedestrians are client-only ambience.
- Chunks stream in around the camera (batched requests with ETag), and unload outside a margin.

## Local development
`pnpm dev` runs the API on SQLite (`.data/parallel.sqlite`), the Mini App (:5173, proxies `/api`) and the admin
panel (:5174). Dev sign-in exists only when `ENVIRONMENT != production` and `DEV_AUTH=1`, and its UI is compiled
out of production bundles (CI checks this).
