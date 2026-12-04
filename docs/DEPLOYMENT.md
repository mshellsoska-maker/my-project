# Deployment (free tier) — only with the owner's permission

The owner approved deploying to the free tier on 2026-12-03. Current setup:
- Bot **@PlayParallelBot**, Mini App short name **Parallel** (`t.me/PlayParallelBot/Parallel`).
- Worker `parallel` at `https://parallel.mshellsoska.workers.dev/`, D1 database `parallel` (migrated).
- Deploys run in GitHub Actions (`.github/workflows/deploy.yml`) with the repository secret `CLOUDFLARE_API_TOKEN`
  (account token with D1 Write, Workers Scripts Write, Account Settings Read). Trigger: a commit message containing
  `[deploy]` on the working branch, or "Run workflow" by hand. Ordinary commits never deploy.
- Worker secrets (`BOT_TOKEN`, `SESSION_SECRET`, `WEBHOOK_SECRET`, `ADMIN_TELEGRAM_IDS`) live only in Cloudflare.
  `SESSION_SECRET`, `WEBHOOK_SECRET`, `ADMIN_TELEGRAM_IDS` are set. `BOT_TOKEN` is added by the owner in the dashboard
  (Workers & Pages → parallel → Settings → Variables and Secrets → Add → Secret).
- Bot wiring is automatic: every cron run (10 min) calls `getWebhookInfo`; if the webhook is not this Worker's
  `WEBAPP_URL` + `/api/v1/telegram/webhook`, it runs setWebhook (with `WEBHOOK_SECRET`), setMyCommands (en/ru),
  setChatMenuButton and short descriptions. The owner can re-run it from `/admin/` → Config → "Connect bot".

The manual steps below remain the reference for a fresh account.

## 1. Telegram
1. Create a bot with @BotFather, keep the token secret.
2. Create a Mini App for the bot (`/newapp`), short name e.g. `play`; its URL is the Worker URL.
3. (Later) enable Stars payments only if the owner decides to turn on monetization.

## 2. Cloudflare
```bash
pnpm install
cd apps/api
npx wrangler login                          # owner's account
npx wrangler d1 create parallel             # copy database_id into wrangler.toml
npx wrangler d1 migrations apply parallel --remote
npx wrangler secret put BOT_TOKEN
npx wrangler secret put SESSION_SECRET      # 48+ random chars: openssl rand -base64 48
npx wrangler secret put WEBHOOK_SECRET      # 32+ random chars [A-Za-z0-9_-]
npx wrangler secret put ADMIN_TELEGRAM_IDS  # owner's numeric Telegram id
```
Set `BOT_USERNAME`, `MINIAPP_SHORT_NAME`, `WEBAPP_URL` in `[vars]`. Build the site with the public bot name:
```bash
VITE_BOT_USERNAME=<bot> VITE_MINIAPP_SHORT_NAME=play pnpm build:site
cd apps/api && npx wrangler deploy
```

### Durable Objects
`wrangler.toml` binds `ROOMS` → class `BuildingRooms` (migration tag `v1`) and `STREETS` → class `StreetRooms`
(tag `v2`), both `new_sqlite_classes`. The first
deploy creates the class; no manual step. Free plan: SQLite-backed DOs only.

## 3. Webhook
Automatic (see above). Manual equivalent:
```bash
curl -s "https://api.telegram.org/bot$BOT_TOKEN/setWebhook" \
  -d url="https://<worker-host>/api/v1/telegram/webhook" \
  -d secret_token="$WEBHOOK_SECRET" \
  -d allowed_updates='["message","pre_checkout_query"]'
```
Set bot commands: /start /play /profile /ranking /season /help /settings /paysupport.

## 4. Checks after deploy
- `GET /api/v1/health` → `{ ok: true }`; open the Mini App from the bot; send `/admin` from the owner account and
  sign in at `/admin/`.
- Keep `monetization` and `real_prizes` OFF until the owner decides otherwise.

## Staging
`wrangler deploy --env staging` with its own D1 database and bot. `DEV_AUTH` must never be set in production.

## Rollback
`npx wrangler rollback` (Worker). D1: Time Travel restore (free tier keeps 7 days).
