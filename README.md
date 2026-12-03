# PARALLEL — Your Second World

A persistent asynchronous multiplayer world for Telegram Mini Apps: life sim, city builder, economy and social
sandbox on an isometric, player-grown map. Runs on Cloudflare Workers + D1 (free tier).

```bash
pnpm install
pnpm dev            # API :8787 (SQLite), Mini App :5173, admin :5174
pnpm check          # typecheck + lint + tests + build
pnpm test:e2e       # Playwright on the local stack
```
Open http://localhost:5173 and use the dev login (dev builds only). Docs: [docs/](docs/) — start with
[PROGRESS](docs/PROGRESS.md), [ARCHITECTURE](docs/ARCHITECTURE.md), [DEPLOYMENT](docs/DEPLOYMENT.md).
